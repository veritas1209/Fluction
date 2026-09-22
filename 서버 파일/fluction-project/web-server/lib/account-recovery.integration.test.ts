import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { createHmac, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '@/models/User';
import AuthRecoveryRequest from '@/models/AuthRecoveryRequest';
import AuthRecoveryThrottle from '@/models/AuthRecoveryThrottle';
import { recoveryMailTestSink } from '@/lib/recovery-mail';
import { completePasswordRecovery, requestAccountRecovery } from '@/lib/account-recovery';

process.env.RECOVERY_MAIL_TRANSPORT = 'test';
process.env.ACCOUNT_RECOVERY_PEPPER = 'integration-test-recovery-pepper-20260922';

const uri = process.env.CREDITS_TEST_MONGODB_URI || process.env.MONGODB_URI;
if (!uri) throw new Error('Disposable MongoDB URI is required');
const runId = randomBytes(5).toString('hex');
const createdUserIds: mongoose.Types.ObjectId[] = [];
const createdRequestIds: string[] = [];
const throttleKeys = new Set<string>();
let sequence = 0;

function digest(value: string) {
  return createHmac('sha256', process.env.ACCOUNT_RECOVERY_PEPPER!).update(value).digest('hex');
}
function trackThrottle(purpose: string, email: string, ip: string) {
  const emailHash = digest(email.toLowerCase());
  const ipHash = digest(ip);
  const now = Date.now();
  for (const delta of [-2_000, 0, 2_000]) {
    const time = now + delta;
    const hour = Math.floor(time / 3_600_000);
    const minute = Math.floor(time / 60_000);
    throttleKeys.add(digest(`hour:email:${purpose}:${emailHash}:${hour}`));
    throttleKeys.add(digest(`hour:ip:${purpose}:${ipHash}:${hour}`));
    throttleKeys.add(digest(`minute:email:${purpose}:${emailHash}:${minute}`));
  }
}

before(async () => {
  await mongoose.connect(uri);
  await Promise.all([User.init(), AuthRecoveryRequest.init(), AuthRecoveryThrottle.init()]);
});
beforeEach(async () => {
  recoveryMailTestSink.length = 0;
});
after(async () => {
  await Promise.all([
    User.deleteMany({ _id: { $in: createdUserIds } }),
    AuthRecoveryRequest.deleteMany({ _id: { $in: createdRequestIds } }),
    AuthRecoveryThrottle.deleteMany({ key: { $in: [...throttleKeys] } }),
  ]);
  await mongoose.disconnect();
});

async function makeUser() {
  sequence += 1;
  const email = `recovery+${runId}${sequence}@gmail.com`;
  const user = await User.create({
    username: `rt${runId}${sequence}`,
    password: await bcrypt.hash('OldPass1!', 4),
    email,
    emailNormalized: email.toLowerCase(),
    sessionVersion: 2,
  });
  createdUserIds.push(user._id);
  return user;
}

test('ID lookup sends the username only to the registered address', async () => {
  const user = await makeUser();
  const ip = '198.51.100.11';
  trackThrottle('find-id', user.email, ip);
  const result = await requestAccountRecovery('find-id', ` ${user.email.toUpperCase()} `, ip);
  createdRequestIds.push(result.requestId);
  assert.equal(recoveryMailTestSink.length, 1);
  assert.match(recoveryMailTestSink[0].text, new RegExp(user.username));
  const row = await AuthRecoveryRequest.findById(result.requestId).lean();
  assert.ok(row?.deliveredAt);
  assert.equal(row?.codeHash, null);
});

test('unknown addresses get a decoy response without mail or account data', async () => {
  const email = `unknown+${runId}@gmail.com`;
  const ip = '198.51.100.12';
  trackThrottle('reset-password', email, ip);
  const result = await requestAccountRecovery('reset-password', email, ip);
  createdRequestIds.push(result.requestId);
  assert.match(result.requestId, /^[a-f\d]{24}$/);
  assert.equal(recoveryMailTestSink.length, 0);
  const row = await AuthRecoveryRequest.findById(result.requestId).lean();
  assert.equal(row?.userId, null);
});

test('password code is hashed, single-use, and revokes earlier sessions', async () => {
  const user = await makeUser();
  const ip = '198.51.100.13';
  trackThrottle('reset-password', user.email, ip);
  const result = await requestAccountRecovery('reset-password', user.email, ip);
  createdRequestIds.push(result.requestId);
  const code = recoveryMailTestSink[0].text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code);
  const row = await AuthRecoveryRequest.findById(result.requestId).lean();
  assert.notEqual(row?.codeHash, code);

  await completePasswordRecovery({
    requestId: result.requestId, email: user.email, code,
    newPassword: 'NewPass1!', newPasswordConfirm: 'NewPass1!',
  });
  const changed = await User.findById(user._id).lean();
  assert.equal(changed?.sessionVersion, 3);
  assert.equal(await bcrypt.compare('NewPass1!', changed?.password || ''), true);
  await assert.rejects(() => completePasswordRecovery({
    requestId: result.requestId, email: user.email, code,
    newPassword: 'OtherPass1!', newPasswordConfirm: 'OtherPass1!',
  }), /만료되었거나|이미 사용/);
});

test('one address cannot create duplicate accounts', async () => {
  const user = await makeUser();
  await assert.rejects(() => User.create({
    username: `du${runId}`, password: 'not-relevant',
    email: user.email.toUpperCase(), emailNormalized: user.email.toLowerCase(),
  }), (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 11000);
});
