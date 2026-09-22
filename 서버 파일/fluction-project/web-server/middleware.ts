import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify, importSPKI } from 'jose';

// ─────────────────────────────────────────────────────────
// 인증 미들웨어 (Edge Runtime 호환)
//
// 공개키는 환경변수 JWT_PUBLIC_KEY 로 주입받음
// → fs/path 사용 불가능한 Edge Runtime 우회
//
// 보호 대상: /generate
// 로그인 안된 사용자 → /login 으로 리다이렉트
// 로그인된 사용자가 /login, /register 접근 → /generate 로 리다이렉트
// ─────────────────────────────────────────────────────────

const ISSUER = 'limbus-app';
const AUDIENCE = 'limbus-users';

const PROTECTED_PATHS = ['/generate', '/mypage', '/history'];
const GUEST_ONLY_PATHS = ['/login', '/register', '/recover'];

// 공개키 캐싱 (모듈 스코프 - 미들웨어 인스턴스 동안 유지)
let cachedPublicKey: CryptoKey | null = null;

async function getPublicKey(): Promise<CryptoKey | null> {
  if (cachedPublicKey) return cachedPublicKey;

  const pem = process.env.JWT_PUBLIC_KEY;
  if (!pem) {
    console.error('[middleware] JWT_PUBLIC_KEY env not set');
    return null;
  }

  // .env에 저장할 때 줄바꿈이 \n 로 들어가는 경우 복원
  const normalized = pem.replace(/\\n/g, '\n');

  try {
    cachedPublicKey = await importSPKI(normalized, 'ES256');
    return cachedPublicKey;
  } catch (e) {
    console.error('[middleware] Failed to import public key:', e);
    return null;
  }
}

async function isAuthenticated(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get('session')?.value;
  if (!token) return false;

  const publicKey = await getPublicKey();
  if (!publicKey) return false;

  try {
    await jwtVerify(token, publicKey, {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    return true;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isProtected = PROTECTED_PATHS.some((p) => pathname.startsWith(p));
  const isGuestOnly = GUEST_ONLY_PATHS.some((p) => pathname.startsWith(p));

  if (!isProtected && !isGuestOnly) {
    return NextResponse.next();
  }

  const authed = await isAuthenticated(req);

  if (isProtected && !authed) {
    const loginUrl = new URL('/login', req.url);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete('session');
    return response;
  }

  if (isGuestOnly && authed) {
    return NextResponse.redirect(new URL('/generate', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)',
  ],
};
