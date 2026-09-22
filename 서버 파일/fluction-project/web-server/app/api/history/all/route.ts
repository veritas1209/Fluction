// app/api/history/all/route.ts
//
// DELETE — 본인 모든 기록 삭제

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import Generation from '@/models/Generation';
import { removeOriginalHistory } from '@/lib/original-history';

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    return await verifyToken(token) as { userId: string; username: string };
  } catch {
    return null;
  }
}

export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });

  try {
    await connectDB();
    await removeOriginalHistory(user.userId);
    const result = await Generation.deleteMany({ userId: user.userId });
    return NextResponse.json({ ok: true, deleted: result.deletedCount });
  } catch (error) {
    console.error('[history/all DELETE]', error);
    return NextResponse.json({ error: '전체 삭제 실패' }, { status: 500 });
  }
}
