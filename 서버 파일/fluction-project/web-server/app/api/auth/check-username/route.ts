import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { validateUsername } from '@/lib/validate';
import { allowUsernameCheck } from '@/lib/username-throttle';

// 회원가입 시 아이디 중복 체크용
// GET /api/auth/check-username?username=xxx
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const username = searchParams.get('username');

    if (!username) {
      return NextResponse.json({ error: '아이디를 입력해주세요' }, { status: 400 });
    }

    // 포맷 검증 먼저 (DB 조회 전에)
    const check = validateUsername(username);
    if (!check.valid) {
      return NextResponse.json({ available: false, error: check.error }, { status: 200 });
    }

    await connectDB();
    if (!await allowUsernameCheck(req.headers)) {
      return NextResponse.json({error:'요청이 많습니다. 잠시 후 다시 시도해주세요.',code:'RATE_LIMITED'},
        {status:429,headers:{'Retry-After':'60','Cache-Control':'no-store'}});
    }
    const existing = await User.findOne({ username }).lean();

    return NextResponse.json({
      available: !existing,
      error: existing ? '이미 사용 중인 아이디입니다' : null,
    });
  } catch (error) {
    console.error('Check username error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
