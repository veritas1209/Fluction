import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { CreditDomainError } from '@/lib/credits';
import { changeCreditMembership, revokeCreditMembership } from '@/lib/credits-engine';
import User from '@/models/User';

const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const actor = await admin(req);
  if (!actor) return new NextResponse(null, { status: 404 });
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
  try {
    const body = await req.json() as { action?: unknown; operationId?: unknown; reason?: unknown };
    const action = body.action;
    const operationId = typeof body.operationId === 'string' ? body.operationId.toLowerCase() : '';
    if (!['activate', 'renew', 'rejoin', 'revoke'].includes(String(action))) {
      return NextResponse.json({ error: 'Invalid membership action' }, { status: 400 });
    }
    if (!OPERATION_ID.test(operationId)) {
      return NextResponse.json({ error: 'operationId must be a UUID v4' }, { status: 400 });
    }
    const target = await User.findById(id).lean<{ role: string }>();
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    if (target.role === 'admin') return NextResponse.json({ error: 'Admin membership is implicit' }, { status: 409 });
    const result = action === 'revoke'
      ? await revokeCreditMembership({
          userId: id, operationId, actorId: actor.userId,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : undefined,
        })
      : await changeCreditMembership({ userId: id, operationId, actorId: actor.userId, action: action as 'activate' | 'renew' | 'rejoin' });
    return NextResponse.json({ ...result, action });
  } catch (error) {
    if (error instanceof CreditDomainError) {
      return NextResponse.json({ error: error.message, code: error.code }, {
        status: error.code === 'USER_NOT_FOUND' ? 404 : 409,
      });
    }
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    console.error('[admin/membership]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
