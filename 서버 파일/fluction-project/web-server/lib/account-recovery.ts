import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import { validateEmail, validatePassword } from '@/lib/validate';
import User from '@/models/User';
import AuthRecoveryRequest from '@/models/AuthRecoveryRequest';
import AuthRecoveryThrottle from '@/models/AuthRecoveryThrottle';
import { assertRecoveryMailConfigured, sendPasswordCodeMail, sendUsernameMail } from './recovery-mail';

const TEN_MINUTES = 10 * 60_000;
const HOUR = 60 * 60_000;

export class RecoveryError extends Error {
  constructor(message: string, public status = 400, public code = 'RECOVERY_ERROR') { super(message); }
}
function pepper() {
  const value = process.env.ACCOUNT_RECOVERY_PEPPER;
  if (!value || value.length < 32) throw new Error('ACCOUNT_RECOVERY_PEPPER is not configured');
  return value;
}
function hash(value: string) { return createHmac('sha256', pepper()).update(value).digest('hex'); }
export function normalizeRecoveryEmail(value: unknown) {
  if (typeof value !== 'string') throw new RecoveryError('올바른 이메일을 입력해주세요');
  const normalized = value.trim().toLowerCase();
  const result = validateEmail(normalized);
  if (!result.valid) throw new RecoveryError(result.error || '올바른 이메일을 입력해주세요');
  return normalized;
}
export function recoveryIp(headers: Headers) {
  return (headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim();
}
async function throttle(key: string, limit: number, expiresAt: Date) {
  const now = new Date();
  await AuthRecoveryThrottle.updateOne({ key, expiresAt: { $lte: now } }, { $set: { count: 0, expiresAt } });
  try {
    const existing = await AuthRecoveryThrottle.findOneAndUpdate(
      { key, count: { $lt: limit } }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false },
    );
    if (!existing) throw new RecoveryError('요청이 너무 많습니다. 잠시 후 다시 시도해주세요.', 429, 'RATE_LIMITED');
  } catch (error: unknown) {
    if ((typeof error === 'object' && error && 'code' in error && error.code === 11000)
      || error instanceof RecoveryError) {
      throw new RecoveryError('요청이 너무 많습니다. 잠시 후 다시 시도해주세요.', 429, 'RATE_LIMITED');
    }
    throw error;
  }
}
async function applyLimits(purpose: string, emailHash: string, ipHash: string, now = Date.now()) {
  const hourBucket = Math.floor(now / HOUR);
  const minuteBucket = Math.floor(now / 60_000);
  await throttle(hash(`hour:email:${purpose}:${emailHash}:${hourBucket}`), 3, new Date((hourBucket + 2) * HOUR));
  await throttle(hash(`hour:ip:${purpose}:${ipHash}:${hourBucket}`), 10, new Date((hourBucket + 2) * HOUR));
  await throttle(hash(`minute:email:${purpose}:${emailHash}:${minuteBucket}`), 1, new Date(now + 2 * 60_000));
}

export async function requestAccountRecovery(purpose: 'find-id' | 'reset-password', rawEmail: unknown, ip: string) {
  const responseNotBefore = Date.now() + (process.env.NODE_ENV === 'test' ? 0 : randomInt(750, 1_101));
  assertRecoveryMailConfigured();
  const email = normalizeRecoveryEmail(rawEmail);
  await connectDB();
  await Promise.all([AuthRecoveryRequest.init(), AuthRecoveryThrottle.init()]);
  const emailHash = hash(email), ipHash = hash(ip);
  await applyLimits(purpose, emailHash, ipHash);
  const user = await User.findOne({ emailNormalized: email }).select('_id username email').lean<{
    _id: mongoose.Types.ObjectId; username: string; email: string;
  }>();
  const _id = new mongoose.Types.ObjectId();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + TEN_MINUTES);
  await AuthRecoveryRequest.create({
    _id, purpose, userId: user?._id ?? null, emailHash, ipHash,
    codeHash: purpose === 'reset-password' ? hash(`${_id}:${code}`) : null,
    expiresAt,
  });
  if (user) {
    try {
      if (purpose === 'find-id') await sendUsernameMail(user.email, user.username);
      else await sendPasswordCodeMail(user.email, code);
      await AuthRecoveryRequest.updateOne({ _id }, { $set: { deliveredAt: new Date() } });
    } catch (error) {
      await AuthRecoveryRequest.deleteOne({ _id, deliveredAt: null });
      console.error('[account-recovery/mail]', purpose, error instanceof Error ? error.message : 'unknown error');
    }
  }
  const remaining = responseNotBefore - Date.now();
  if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
  return { requestId: String(_id), expiresInSeconds: 600 };
}

export async function completePasswordRecovery(input: {
  requestId: unknown; email: unknown; code: unknown; newPassword: unknown; newPasswordConfirm: unknown;
}) {
  const email = normalizeRecoveryEmail(input.email);
  if (typeof input.requestId !== 'string' || !mongoose.isValidObjectId(input.requestId)
    || typeof input.code !== 'string' || !/^\d{6}$/.test(input.code)) {
    throw new RecoveryError('보안 코드가 올바르지 않습니다', 400, 'INVALID_CODE');
  }
  if (typeof input.newPassword !== 'string' || input.newPassword !== input.newPasswordConfirm) {
    throw new RecoveryError('새 비밀번호가 일치하지 않습니다');
  }
  const password = validatePassword(input.newPassword);
  if (!password.valid) throw new RecoveryError(password.error || '새 비밀번호를 확인해주세요');
  await connectDB();
  const now = new Date();
  const row = await AuthRecoveryRequest.findOneAndUpdate({
    _id: input.requestId, purpose: 'reset-password', emailHash: hash(email), userId: { $ne: null },
    deliveredAt: { $ne: null }, usedAt: null, expiresAt: { $gt: now }, attempts: { $lt: 5 },
  }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
  if (!row) throw new RecoveryError('보안 코드가 만료되었거나 올바르지 않습니다', 400, 'INVALID_CODE');
  const expected = hash(`${row._id}:${input.code}`);
  const actualBuffer = Buffer.from(row.codeHash || '', 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
    throw new RecoveryError('보안 코드가 만료되었거나 올바르지 않습니다', 400, 'INVALID_CODE');
  }
  const user = await User.findById(row.userId).select('password sessionVersion');
  if (!user) throw new RecoveryError('보안 코드가 만료되었거나 올바르지 않습니다', 400, 'INVALID_CODE');
  if (await bcrypt.compare(input.newPassword, user.password)) {
    throw new RecoveryError('기존 비밀번호와 다른 비밀번호를 사용해주세요');
  }
  const claimed = await AuthRecoveryRequest.updateOne({ _id: row._id, usedAt: null }, { $set: { usedAt: now } });
  if (claimed.modifiedCount !== 1) throw new RecoveryError('이미 사용된 보안 코드입니다', 409, 'CODE_USED');
  const nextPassword = await bcrypt.hash(input.newPassword, 12);
  const changed = await User.updateOne(
    { _id: user._id, password: user.password },
    { $set: { password: nextPassword }, $inc: { sessionVersion: 1 } },
  );
  if (changed.modifiedCount !== 1) {
    await AuthRecoveryRequest.updateOne({ _id: row._id, usedAt: now }, { $set: { usedAt: null } });
    throw new RecoveryError('비밀번호가 이미 변경되었습니다. 다시 시도해주세요.', 409, 'PASSWORD_CHANGED');
  }
  await AuthRecoveryRequest.updateMany(
    { userId: user._id, purpose: 'reset-password', usedAt: null }, { $set: { usedAt: now } },
  );
}
