// /api/user/email
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { validateEmail } from '@/lib/validate';

export async function PATCH(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) {
      return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
    }

    const payload = await verifyToken(token) as { userId: string; username: string };

    const { email } = await req.json();

    if (typeof email !== 'string' || !email.trim()) {
      return NextResponse.json({ error: '계정 복구에 사용할 이메일을 입력해주세요' }, { status: 400 });
    }
    const normalized = email.trim().toLowerCase();
    const check = validateEmail(normalized);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    await connectDB();
    if (await User.exists({ emailNormalized: normalized, _id: { $ne: payload.userId } })) {
      return NextResponse.json({ error: '이미 다른 계정에 등록된 이메일입니다' }, { status: 409 });
    }
    await User.findByIdAndUpdate(payload.userId, { email: normalized, emailNormalized: normalized });

    return NextResponse.json({ message: '이메일이 변경되었습니다', email: normalized });
  } catch (error: unknown) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 11000) {
      return NextResponse.json({ error: '이미 다른 계정에 등록된 이메일입니다' }, { status: 409 });
    }
    console.error('Update email error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
