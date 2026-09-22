// /api/user/password
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { signToken, verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { validatePassword } from '@/lib/validate';

export async function PATCH(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) {
      return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
    }

    const payload = await verifyToken(token) as { userId: string; username: string };
    const { currentPassword, newPassword, newPasswordConfirm } = await req.json();

    if (!currentPassword || !newPassword) {
      return NextResponse.json({ error: '비밀번호를 입력해주세요' }, { status: 400 });
    }

    if (newPassword !== newPasswordConfirm) {
      return NextResponse.json({ error: '새 비밀번호가 일치하지 않습니다' }, { status: 400 });
    }

    const check = validatePassword(newPassword);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    if (currentPassword === newPassword) {
      return NextResponse.json({ error: '새 비밀번호는 현재 비밀번호와 달라야 합니다' }, { status: 400 });
    }

    await connectDB();
    const user = await User.findById(payload.userId);
    if (!user) {
      return NextResponse.json({ error: '사용자를 찾을 수 없습니다' }, { status: 401 });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return NextResponse.json({ error: '현재 비밀번호가 일치하지 않습니다' }, { status: 401 });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    user.password = hashed;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save();

    const renewed = await signToken({
      userId: user._id.toString(), username: user.username, sessionVersion: user.sessionVersion,
    });
    const response = NextResponse.json({ message: '비밀번호가 변경되었습니다' });
    response.cookies.set('session', renewed, {
      httpOnly: true, secure: true, sameSite: 'lax', maxAge: 60 * 60 * 24, path: '/',
    });
    return response;
  } catch (error) {
    console.error('Update password error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
