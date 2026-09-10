import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { reconcilePendingGenerationRequests } from '@/lib/generation-recovery-server';
import User from '@/models/User';

async function admin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string };
    await connectDB();
    const user = await User.findById(payload.userId).lean<{ role: string }>();
    return user?.role === 'admin' ? payload : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  if (!await admin(req)) return new NextResponse(null, { status: 404 });
  const rawLimit = Number(new URL(req.url).searchParams.get('limit') || 50);
  const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 50));
  const summary = await reconcilePendingGenerationRequests(limit);
  return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
}
