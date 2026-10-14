// /api/user/delete
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import Generation from '@/models/Generation';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import WebSession from '@/models/WebSession';
import { removeOriginalHistory } from '@/lib/original-history';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) {
      return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
    }

    const payload = await verifyToken(token) as { userId: string; username: string };
    const { password } = await req.json();

    if (!password) {
      return NextResponse.json({ error: '비밀번호를 입력해주세요' }, { status: 400 });
    }

    await connectDB();
    const user = await User.findById(payload.userId);
    if (!user) {
      return NextResponse.json({ error: '사용자를 찾을 수 없습니다' }, { status: 401 });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return NextResponse.json({ error: '비밀번호가 일치하지 않습니다' }, { status: 401 });
    }

    await removeOriginalHistory(payload.userId);
    await Promise.all([
      User.findByIdAndDelete(payload.userId),
      Generation.deleteMany({ userId: payload.userId }),
      GeneratedImageAccess.deleteMany({ userId: payload.userId }),
      WebSession.deleteMany({ userId: payload.userId }),
    ]);

    // 세션 쿠키 삭제
    const response = NextResponse.json({ message: '계정이 삭제되었습니다' });
    response.cookies.delete('session');
    return response;
  } catch (error) {
    console.error('Delete account error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
