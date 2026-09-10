// app/api/admin/users/route.ts
//
// GET — 사용자 목록 (페이징, 검색)
//   ?page=1&limit=20&q=keyword

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getRolePolicy } from '@/lib/quota';
import User from '@/models/User';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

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

// 정규식 특수문자 이스케이프 (검색어 안전 처리)
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return notFound();

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1);
    const limit = Math.min(
      MAX_LIMIT,
      Math.max(1, parseInt(searchParams.get('limit') || `${DEFAULT_LIMIT}`) || DEFAULT_LIMIT)
    );
    const q = (searchParams.get('q') || '').trim().slice(0, 50); // 최대 50자

    // 검색 필터
    const filter: Record<string, unknown> = {};
    if (q) {
      filter.username = { $regex: escapeRegex(q), $options: 'i' };
    }

    // 병렬: 총 개수 + 페이지 데이터
    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort({ createdAt: -1 })  // 가입일 최신순
        .skip((page - 1) * limit)
        .limit(limit)
        .select('username email role dailyCount dailyResetAt totalCount inFlight inFlightCount inFlightSince createdAt')
        .lean(),
    ]);

    return NextResponse.json({
      users: users.map((u) => {
        const now = new Date();
        const resetAt = u.dailyResetAt ? new Date(u.dailyResetAt) : null;
        // dailyResetAt이 과거면 실효 dailyCount는 0
        const effectiveDailyCount = (resetAt && resetAt > now) ? (u.dailyCount ?? 0) : 0;
  
        return {
          id: String(u._id),
          username: u.username,
          email: u.email ?? null,
          role: u.role,
          dailyCount: effectiveDailyCount,    // ← 보정된 값
          dailyLimit: getRolePolicy(u.role).dailyLimit,
          totalCount: u.totalCount ?? 0,
          inFlight: u.inFlight ?? false,
          createdAt: u.createdAt,
        };
      }),

      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('[admin/users]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
