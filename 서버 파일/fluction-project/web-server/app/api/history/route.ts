// app/api/history/route.ts
//
// GET    — 본인 기록 목록 (페이징 옵션)
// POST   — 새 기록 추가 (썸네일 + 메타데이터)
// DELETE — 선택 삭제 (body: { ids: string[] })

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import Generation from '@/models/Generation';
import OriginalGeneration from '@/models/OriginalGeneration';
import { removeOriginalHistory } from '@/lib/original-history';
import GenerationRequest from '@/models/GenerationRequest';
import CreditOperation from '@/models/CreditOperation';
import { historyCreditView, type HistoryCreditOperation } from '@/lib/history-credit';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';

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
    const rawOffset = Number(new URL(req.url).searchParams.get('offset') || 0);
    const offset = Number.isSafeInteger(rawOffset) ? Math.max(0, Math.min(3000, rawOffset)) : 0;
    const legacy = await Generation.find({ userId: user.userId })
      .sort({ createdAt: -1 })
      .limit(offset + HISTORY_LIMIT + 1)
      .select('prompt ratio quality steps seed thumbnail createdAt requestId profile')
      .lean();
    const originals = await OriginalGeneration.find({ userId: user.userId, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 }).limit(offset + HISTORY_LIMIT + 1).lean();
    const originalIds = new Set(originals.map((item: Record<string, unknown>) => String(item._id)));
    const merged = [...originals, ...legacy.filter((item: Record<string, unknown>) => !originalIds.has(String(item._id)))]
      .sort((a, b) => new Date(b.createdAt as string).getTime() - new Date(a.createdAt as string).getTime());
    const items = merged.slice(offset, offset + HISTORY_LIMIT);

    const requestIds = items.map((item: Record<string, unknown>) => item.requestId)
      .filter((id: unknown): id is string => typeof id === 'string');
    const delivered = requestIds.length ? await GenerationRequest.find({
      userId: user.userId, operationId: { $in: requestIds }, deliveryVerifiedAt: { $ne: null },
    }).select('operationId').lean<Array<{ operationId: string }>>() : [];
    const operations = delivered.length ? await CreditOperation.find({
      userId: user.userId, kind: 'generation', operationId: { $in: delivered.map(row => row.operationId) },
    }).select('operationId state amount adminExempt').lean<Array<HistoryCreditOperation & { operationId: string }>>() : [];
    const byRequest = new Map(operations.map(operation => [operation.operationId, operation]));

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
        profile: i.profile,
        originalUrl: i.jobId ? `/api/image?job=${encodeURIComponent(String(i.jobId))}&image=0&download=1` : null,
        expiresAt: i.expiresAt || null,
        ...historyCreditView(byRequest.get(String(i.requestId))),
      })),
      limit: HISTORY_LIMIT,
      hasMore: merged.length > offset + HISTORY_LIMIT,
      nextOffset: offset + items.length,
    }, { headers: { 'Cache-Control': 'no-store' } });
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
    const { thumbnail, requestId, prompt } = body;
    let { ratio, quality, steps, seed } = body;
    let profile: string | undefined;

    if (requestId !== undefined) {
      if (typeof requestId !== 'string' || !/^[a-zA-Z0-9:_-]{1,160}$/.test(requestId)) {
        return NextResponse.json({ error: '잘못된 작업 ID' }, { status: 400 });
      }
      await connectDB();
      const request = await GenerationRequest.findOne({
        operationId: requestId, userId: user.userId, state: 'delivered',
      }).select('promptHash ratio quality steps resolvedSeed profile').lean<{
        promptHash: string; ratio: string; quality: string; steps: number; resolvedSeed: number; profile: string;
      }>();
      if (!request) {
        return NextResponse.json({ error: '완료된 생성 작업을 확인할 수 없습니다' }, { status: 409 });
      }
      // Generation requests deliberately erase plaintext on delivery. Verify the client's
      // original prompt against the retained hash; never extend server prompt retention.
      if (typeof prompt !== 'string' || createHash('sha256').update(prompt.trim()).digest('hex') !== request.promptHash) {
        return NextResponse.json({ error: '생성 작업의 설명과 일치하지 않습니다' }, { status: 400 });
      }
      ({ ratio, quality, steps, profile } = request);
      seed = request.resolvedSeed;
    }

    // 입력 검증
    if (typeof prompt !== 'string' || !prompt.trim() || Array.from(prompt.trim()).length > 2000) {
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
    const record = {
      userId: user.userId,
      prompt: prompt.trim(),
      ratio,
      quality,
      steps,
      seed,
      thumbnail,
      ...(requestId ? { requestId, profile } : {}),
    };
    if (requestId) {
      // Stable per-owner ID uses MongoDB's existing _id uniqueness, so no index migration
      // or backfill is needed to make foreground/recovery saves idempotent.
      const historyId = new mongoose.Types.ObjectId(createHash('sha256')
        .update(JSON.stringify(['history-v1', user.userId, requestId])).digest('hex').slice(0, 24));
      try {
        await Generation.findOneAndUpdate({ _id: historyId, userId: user.userId, requestId },
          { $setOnInsert: record }, { upsert: true, runValidators: true });
      } catch (error) {
        // Concurrent saves for the same generated result are harmless.
        if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000
          || !await Generation.exists({ _id: historyId, userId: user.userId, requestId })) throw error;
      }
    } else {
      // Compatibility with already-open clients. No supplied charge is ever trusted.
      await Generation.create(record);
    }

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
      await Generation.deleteMany({ userId: user.userId, _id: { $in: idsToDelete } });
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
    const originals = await removeOriginalHistory(user.userId, validIds);
    const result = await Generation.deleteMany({
      _id: { $in: validIds },
      userId: user.userId,
    });

    return NextResponse.json({ ok: true, deleted: result.deletedCount + originals.deletedCount });
  } catch (error) {
    console.error('[history DELETE]', error);
    return NextResponse.json({ error: '삭제 실패' }, { status: 500 });
  }
}
