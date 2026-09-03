// app/api/admin/users/[id]/route.ts
//
// PATCH — 사용자 수정
//   body: { role?: 'user'|'pro'|'admin', resetDaily?: boolean }
//
// 자기 자신을 admin에서 강등하는 건 차단 (락아웃 방지)

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getRolePolicy } from '@/lib/quota';
import User from '@/models/User';
import mongoose from 'mongoose';

const VALID_ROLES = ['user', 'pro', 'admin'] as const;
type ValidRole = (typeof VALID_ROLES)[number];

function notFound() {
  return new NextResponse(null, { status: 404 });
}

async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string; username: string };
    await connectDB();
    const userDoc = await User.findById(payload.userId).lean<{ role: string }>();
    if (!userDoc || userDoc.role !== 'admin') return null;
    return payload;
  } catch {
    return null;
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin(req);
  if (!admin) return notFound();

  const { id } = await params;

  // MongoDB ObjectId 유효성 검사
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
  }

  try {
    const body = await req.json();
    const updates: Record<string, unknown> = {};

    // role 변경
    if (body.role !== undefined) {
      if (!VALID_ROLES.includes(body.role)) {
        return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
      }

      // 자기 자신을 admin에서 강등하는 건 차단 (락아웃 방지)
      if (id === admin.userId && body.role !== 'admin') {
        return NextResponse.json(
          { error: '자기 자신의 admin 권한은 해제할 수 없습니다' },
          { status: 400 }
        );
      }

      updates.role = body.role as ValidRole;
    }

    // 사용량 리셋
    if (body.resetDaily === true) {
      updates.dailyCount = 0;
      // 동시성 슬롯도 같이 해제 (혹시 stale 락 있으면 정리)
      updates.inFlight = false;
      updates.inFlightCount = 0;
      updates.inFlightSince = null;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid updates' }, { status: 400 });
    }

    const updated = await User.findByIdAndUpdate(id, updates, { returnDocument: 'after' })
      .select('username email role dailyCount dailyResetAt totalCount inFlight createdAt')
      .lean<{
        _id: mongoose.Types.ObjectId;
        username: string;
        email: string | null;
        role: string;
        dailyCount: number;
        dailyResetAt: Date | null;
        totalCount: number;
        inFlight: boolean;
        createdAt: Date;
      }>();

    if (!updated) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const resetAt = updated.dailyResetAt ? new Date(updated.dailyResetAt) : null;
    const effectiveDailyCount = resetAt && resetAt > new Date() ? updated.dailyCount : 0;

    return NextResponse.json({
      user: {
        id: String(updated._id),
        username: updated.username,
        email: updated.email ?? null,
        role: updated.role,
        dailyCount: effectiveDailyCount,
        dailyLimit: getRolePolicy(updated.role).dailyLimit,
        totalCount: updated.totalCount,
        inFlight: updated.inFlight,
        createdAt: updated.createdAt,
      },
    });
  } catch (error) {
    console.error('[admin/users/:id]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
