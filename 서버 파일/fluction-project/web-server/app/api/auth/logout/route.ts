import { NextRequest, NextResponse } from 'next/server';
import { revokeToken } from '@/lib/crypto/jwt';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (token) await revokeToken(token);
  } catch {
    return NextResponse.json({ error: '세션을 종료하지 못했습니다. 잠시 후 다시 시도해주세요.' }, { status: 503 });
  }
  const response = NextResponse.json({ message: '로그아웃 성공' });
  response.cookies.delete('session');
  return response;
}
