import { NextRequest, NextResponse } from 'next/server';
import { completePasswordRecovery, RecoveryError } from '@/lib/account-recovery';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    await completePasswordRecovery({
      requestId: body?.requestId,
      email: body?.email,
      code: body?.code,
      newPassword: body?.newPassword,
      newPasswordConfirm: body?.newPasswordConfirm,
    });
    const response = NextResponse.json({ message: '비밀번호가 변경되었습니다. 새 비밀번호로 로그인해주세요.' });
    response.cookies.delete('session');
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error: unknown) {
    if (error instanceof RecoveryError) {
      const response = NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
    console.error('[account-recovery/reset]', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: '비밀번호를 변경할 수 없습니다. 잠시 후 다시 시도해주세요.' }, { status: 500 });
  }
}
