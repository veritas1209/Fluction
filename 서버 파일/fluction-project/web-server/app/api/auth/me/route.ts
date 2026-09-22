import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getCreditAccount } from '@/lib/credits-engine';
import User from '@/models/User';

export async function GET(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  let payload: { userId: string; username: string };
  try {
    payload = await verifyToken(token) as { userId: string; username: string };
  } catch {
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    await connectDB();
    const user = await User.findById(payload.userId).lean<{
      username: string; email: string | null; role: string; totalCount: number; createdAt: Date;
    }>();
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 401 });
    const account = await getCreditAccount(payload.userId);
    return NextResponse.json({
      userId: payload.userId,
      username: user.username,
      email: user.email,
      role: account.isAdmin ? 'admin' : account.membership.active ? 'pro' : 'user',
      totalCount: user.totalCount,
      createdAt: user.createdAt,
      account,
      credits: account,
      proExpiresAt: account.membership.expiresAt,
      usage: null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[auth/me]', error);
    return NextResponse.json({ error: 'Unable to load account' }, { status: 503 });
  }
}
