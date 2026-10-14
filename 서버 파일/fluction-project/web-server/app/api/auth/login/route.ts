import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { signToken } from '@/lib/crypto/jwt';

export async function POST(req: NextRequest) {
  try {
    let body;
    try { body = await req.json(); } catch { return NextResponse.json({ error: '올바른 요청이 아닙니다' }, { status: 400 }); }
    const { username, password } = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password
      || username.length > 100 || password.length > 100) {
      return NextResponse.json({ error: '아이디와 비밀번호를 입력해주세요' }, { status: 400 });
    }
    await connectDB();

    const user = await User.findOne({ username });
    if (!user) {
      return NextResponse.json({ error: '아이디 또는 비밀번호가 틀렸습니다' }, { status: 401 });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return NextResponse.json({ error: '아이디 또는 비밀번호가 틀렸습니다' }, { status: 401 });
    }

    const token = await signToken({
      userId: user._id.toString(),
      username: user.username,
      sessionVersion: user.sessionVersion ?? 0,
    });

    const response = NextResponse.json({ message: '로그인 성공' }, { status: 200 });
    response.cookies.set('session', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
      path: '/',
    });

    return response;
     } catch (error) {
       console.error('Login failed:', error instanceof Error ? error.name : 'UnknownError');
       return NextResponse.json({ error: '서버 오류' }, { status: 500 });
     }
}
