import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { CreditDomainError } from '@/lib/credits';
import { getCreditAccount } from '@/lib/credits-engine';
import User from '@/models/User';

const ROLES = ['user', 'pro', 'admin'] as const;
async function admin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string };
    await connectDB();
    const user = await User.findById(payload.userId).lean<{ role: string }>();
    return user?.role === 'admin' ? payload : null;
  } catch { return null; }
}
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const actor = await admin(req);
  if (!actor) return new NextResponse(null, { status: 404 });
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
  try {
    const body = await req.json() as { role?: unknown; resetDaily?: unknown };
    const target = await User.findById(id).lean<{ role: string }>();
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    if (body.role !== undefined && !ROLES.includes(body.role as typeof ROLES[number])) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }
    if (id === actor.userId && body.role && body.role !== 'admin') {
      return NextResponse.json({ error: 'You cannot remove your own admin role' }, { status: 400 });
    }
    if (body.role === 'pro') {
      return NextResponse.json({
        error: 'Use the membership endpoint to activate, renew, or rejoin PRO',
        code: 'USE_MEMBERSHIP_ENDPOINT',
      }, { status: 409 });
    }
    const updates: Record<string, unknown> = {};
    if (body.role !== undefined) updates.role = body.role;
    if (body.resetDaily === true) updates.dailyCount = 0;
    if (!Object.keys(updates).length) {
      return NextResponse.json({ error: 'No valid updates' }, { status: 400 });
    }
    if (Object.keys(updates).length) await User.updateOne({ _id: id }, { $set: updates });
    const user = await User.findById(id).select('username email role dailyCount totalCount inFlight createdAt').lean();
    const account = await getCreditAccount(id);
    return NextResponse.json({ user: {
      id: String(user!._id), username: user!.username, email: user!.email ?? null,
      role: account.isAdmin ? 'admin' : account.membership.active ? 'pro' : 'user', dailyCount: user!.dailyCount ?? 0, totalCount: user!.totalCount ?? 0,
      inFlight: user!.inFlight ?? false, createdAt: user!.createdAt,
      account, proExpiresAt: account.membership.expiresAt,
    } });
  } catch (error) {
    if (error instanceof CreditDomainError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    }
    console.error('[admin/users/:id]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
