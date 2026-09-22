import { NextRequest, NextResponse } from 'next/server';
import { RecoveryError, recoveryIp, requestAccountRecovery } from '@/lib/account-recovery';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body?.purpose !== 'find-id' && body?.purpose !== 'reset-password') {
      return NextResponse.json({ error: '요청 종류를 확인해주세요' }, { status: 400 });
    }
    const result = await requestAccountRecovery(body.purpose, body.email, recoveryIp(req.headers));
    const response = NextResponse.json({
      message: body.purpose === 'find-id'
        ? '등록된 계정이 있다면 아이디 안내 메일을 보냈습니다.'
        : '등록된 계정이 있다면 비밀번호 재설정 코드를 보냈습니다.',
      ...(body.purpose === 'reset-password' ? result : {}),
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: unknown) {
    if (error instanceof RecoveryError) {
      const response = NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
      response.headers.set('Cache-Control', 'no-store');
      if (error.status === 429) response.headers.set('Retry-After', '60');
      return response;
    }
    console.error('[account-recovery/request]', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: '메일 전송 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.' }, { status: 503 });
  }
}
