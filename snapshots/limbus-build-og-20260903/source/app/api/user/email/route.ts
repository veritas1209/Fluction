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

    // 빈 문자열이면 null (이메일 제거)
    const normalized = email && typeof email === 'string' && email.trim() !== ''
      ? email.trim()
      : null;

    if (normalized !== null) {
      const check = validateEmail(normalized);
      if (!check.valid) {
        return NextResponse.json({ error: check.error }, { status: 400 });
      }
    }

    await connectDB();
    await User.findByIdAndUpdate(payload.userId, { email: normalized });

    return NextResponse.json({ message: '이메일이 변경되었습니다', email: normalized });
  } catch (error) {
    console.error('Update email error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
