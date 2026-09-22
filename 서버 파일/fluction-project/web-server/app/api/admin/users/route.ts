import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getCreditAccount } from '@/lib/credits-engine';
import User from '@/models/User';

const MAX_LIMIT = 100;
function notFound() { return new NextResponse(null, { status: 404 }); }
async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string; username: string };
    await connectDB();
    const user = await User.findById(payload.userId).lean<{ role: string }>();
    return user?.role === 'admin' ? payload : null;
  } catch { return null; }
}
function escapeRegex(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
export async function GET(req: NextRequest) {
  if (!await requireAdmin(req)) return notFound();
  try {
    const params = new URL(req.url).searchParams;
    const page = Math.max(1, Number.parseInt(params.get('page') || '1') || 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(params.get('limit') || '20') || 20));
    const q = (params.get('q') || '').trim().slice(0, 50);
    const filter = q ? { username: { $regex: escapeRegex(q), $options: 'i' } } : {};
    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
        .select('username email role dailyCount totalCount inFlight inFlightCount createdAt').lean(),
    ]);
    const items = await Promise.all(users.map(async (user) => {
      const account = await getCreditAccount(String(user._id));
      return {
        id: String(user._id), username: user.username, email: user.email ?? null, role: account.isAdmin ? 'admin' : account.membership.active ? 'pro' : 'user',
        dailyCount: user.dailyCount ?? 0, totalCount: user.totalCount ?? 0,
        inFlight: (user.inFlightCount ?? 0) > 0 || user.inFlight === true,
        createdAt: user.createdAt, account, proExpiresAt: account.membership.expiresAt,
      };
    }));
    return NextResponse.json({
      users: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin/users]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
