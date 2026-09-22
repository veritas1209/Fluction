import { SignJWT, jwtVerify } from 'jose';
import { getKeys } from './keys';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';

const ISSUER = 'limbus-app';
const AUDIENCE = 'limbus-users';

export async function signToken(payload: { userId: string; username: string; sessionVersion: number }) {
  const { privateKey } = await getKeys();
  
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'ES256' })
    .setIssuedAt()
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
  if (typeof payload.userId !== 'string' || !Number.isInteger(tokenSessionVersion)) {
    throw new Error('Invalid session claims');
  }
  await connectDB();
  const user = await User.findById(payload.userId).select('sessionVersion').lean<{ sessionVersion?: number }>();
  if (!user || (user.sessionVersion ?? 0) !== tokenSessionVersion) {
    throw new Error('Session was revoked');
  }
  return payload;
}
