// app/api/history/route.ts
//
// GET    — 본인 기록 목록 (페이징 옵션)
// POST   — 새 기록 추가 (썸네일 + 메타데이터)
// DELETE — 선택 삭제 (body: { ids: string[] })

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import Generation from '@/models/Generation';
import mongoose from 'mongoose';

const HISTORY_LIMIT = 30;          // 사용자당 최대 보관 개수
const VALID_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const VALID_QUALITIES = ['low', 'medium', 'high'];

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    return await verifyToken(token) as { userId: string; username: string };
  } catch {
    return null;
  }
}

// ─── GET — 본인 기록 목록 ───
export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });

  try {
    await connectDB();
    const items = await Generation.find({ userId: user.userId })
      .sort({ createdAt: -1 })
      .limit(HISTORY_LIMIT)
      .select('prompt ratio quality steps seed thumbnail createdAt')
      .lean();

    return NextResponse.json({
      items: items.map((i: Record<string, unknown>) => ({
        id: String(i._id),
        prompt: i.prompt,
        ratio: i.ratio,
        quality: i.quality,
        steps: i.steps,
        seed: i.seed,
        thumbnail: i.thumbnail,
        createdAt: i.createdAt,
      })),
      limit: HISTORY_LIMIT,
    });
  } catch (error) {
    console.error('[history GET]', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}

// ─── POST — 새 기록 추가 ───
export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });

  try {
    const body = await req.json();
    const { prompt, ratio, quality, steps, seed, thumbnail } = body;

    // 입력 검증
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) {
      return NextResponse.json({ error: '잘못된 프롬프트' }, { status: 400 });
    }
    if (!VALID_RATIOS.includes(ratio)) {
      return NextResponse.json({ error: '잘못된 비율' }, { status: 400 });
    }
    if (!VALID_QUALITIES.includes(quality)) {
      return NextResponse.json({ error: '잘못된 품질' }, { status: 400 });
    }
    if (typeof steps !== 'number' || steps < 1 || steps > 100) {
      return NextResponse.json({ error: '잘못된 steps' }, { status: 400 });
    }
    if (typeof seed !== 'number') {
      return NextResponse.json({ error: '잘못된 seed' }, { status: 400 });
    }
    // 썸네일 검증: data:image/...;base64,... 형식 + 크기 제한 (100KB 이하)
    if (typeof thumbnail !== 'string'
        || !thumbnail.startsWith('data:image/')
        || thumbnail.length > 200000) {
      return NextResponse.json({ error: '잘못된 썸네일' }, { status: 400 });
    }

    await connectDB();

    // 새 기록 추가
    await Generation.create({
      userId: user.userId,
      prompt: prompt.trim(),
      ratio,
      quality,
      steps,
      seed,
      thumbnail,
    });

    // 30개 초과 시 가장 오래된 거 삭제
    const count = await Generation.countDocuments({ userId: user.userId });
    if (count > HISTORY_LIMIT) {
      const excess = count - HISTORY_LIMIT;
      const oldestIds = await Generation
        .find({ userId: user.userId })
        .sort({ createdAt: 1 })
        .limit(excess)
        .select('_id')
        .lean();
      const idsToDelete = oldestIds.map((doc: Record<string, unknown>) => doc._id);
      await Generation.deleteMany({ _id: { $in: idsToDelete } });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[history POST]', error);
    return NextResponse.json({ error: '저장 실패' }, { status: 500 });
  }
}

// ─── DELETE — 선택 삭제 ───
export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });

  try {
    const body = await req.json().catch(() => ({}));
    const ids: unknown = body.ids;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: '삭제할 항목이 없습니다' }, { status: 400 });
    }

    // 유효한 ObjectId만 필터
    const validIds = ids.filter(
      (id): id is string => typeof id === 'string' && mongoose.isValidObjectId(id)
    );
    if (validIds.length === 0) {
      return NextResponse.json({ error: '유효한 ID가 없습니다' }, { status: 400 });
    }

    await connectDB();

    // 본인 기록만 삭제 (다른 사용자 거 못 건드림)
    const result = await Generation.deleteMany({
      _id: { $in: validIds },
      userId: user.userId,
    });

    return NextResponse.json({ ok: true, deleted: result.deletedCount });
  } catch (error) {
    console.error('[history DELETE]', error);
    return NextResponse.json({ error: '삭제 실패' }, { status: 500 });
  }
}
