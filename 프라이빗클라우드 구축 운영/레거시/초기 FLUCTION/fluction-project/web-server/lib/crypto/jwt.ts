import { SignJWT, jwtVerify } from 'jose';
import { getKeys } from './keys';

const ISSUER = 'limbus-app';
const AUDIENCE = 'limbus-users';

export async function signToken(payload: { userId: string; username: string }) {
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
  
  return payload;
}
