import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

function denied() {
  return new NextResponse(null, {
    status: 403,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return denied();

  try {
    const payload = await verifyToken(token) as { userId?: string };
    if (!payload.userId) return denied();

    await connectDB();
    const user = await User.findById(payload.userId).select('role').lean<{ role?: string }>();
    if (!user || user.role !== 'admin') return denied();

    return new NextResponse(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-Grafana-User': `fluction-${payload.userId}`,
      },
    });
  } catch {
    return denied();
  }
}
