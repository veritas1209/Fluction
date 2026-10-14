import { SignJWT, jwtVerify } from 'jose';
import { getKeys } from './keys';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import WebSession from '@/models/WebSession';
import { randomUUID } from 'node:crypto';

const ISSUER = 'limbus-app';
const AUDIENCE = 'limbus-users';

export async function signToken(payload: { userId: string; username: string; sessionVersion: number }) {
  const { privateKey } = await getKeys();
  await connectDB();
  const jti = randomUUID();
  await WebSession.create({ jti, userId: payload.userId, expiresAt: new Date(Date.now() + 86400_000) });
  
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'ES256' })
    .setIssuedAt()
    .setJti(jti)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime('24h')
    .sign(privateKey);
}

export async function verifyToken(token: string) {
  const { publicKey } = await getKeys();
  
  const { payload } = await jwtVerify(token, publicKey, {
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  
  const tokenSessionVersion = payload.sessionVersion === undefined ? 0 : payload.sessionVersion;
  if (typeof payload.userId !== 'string' || typeof payload.jti !== 'string' || !Number.isInteger(tokenSessionVersion)) {
    throw new Error('Invalid session claims');
  }
  await connectDB();
  const user = await User.findById(payload.userId).select('sessionVersion').lean<{ sessionVersion?: number }>();
  if (!user || (user.sessionVersion ?? 0) !== tokenSessionVersion) {
    throw new Error('Session was revoked');
  }
  if (!await WebSession.exists({ jti: payload.jti, userId: payload.userId, expiresAt: { $gt: new Date() } })) {
    throw new Error('Session was revoked');
  }
  return payload;
}

export async function revokeToken(token: string) {
  const { publicKey } = await getKeys();
  let payload;
  try { ({ payload } = await jwtVerify(token, publicKey, { issuer: ISSUER, audience: AUDIENCE })); }
  catch { return; } // Invalid or expired cookies have no active session to revoke.
  if (typeof payload.jti !== 'string' || typeof payload.userId !== 'string') return;
  await connectDB();
  await WebSession.deleteOne({ jti: payload.jti, userId: payload.userId });
}
