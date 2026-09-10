import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { getUsageInfo } from '@/lib/quota';

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) {
      return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
    }

    const payload = await verifyToken(token) as { userId: string; username: string };

    await connectDB();
    const user = await User.findById(payload.userId).lean<{
      _id: unknown;
      username: string;
      email: string | null;
      role: string;
      totalCount: number;
      createdAt: Date;
    }>();
    if (!user) {
      return NextResponse.json({ error: '사용자를 찾을 수 없습니다' }, { status: 401 });
    }

    const usage = await getUsageInfo(payload.userId);

    return NextResponse.json({
      userId: payload.userId,
      username: user.username,
      email: user.email,
      role: user.role,
      totalCount: user.totalCount,
      createdAt: user.createdAt,
      usage: usage ? {
        dailyCount: usage.dailyCount,
        dailyLimit: usage.dailyLimit,
        isAdmin: usage.isAdmin,
        resetAt: usage.resetAt,
      } : null,
    });
  } catch {
    return NextResponse.json({ error: '세션이 만료되었습니다' }, { status: 401 });
  }
}
