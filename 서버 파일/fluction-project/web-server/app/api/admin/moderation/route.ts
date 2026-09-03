import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import {
  getModerationPolicy,
  invalidateModerationPolicyCache,
} from '@/lib/moderation';
import { ModerationCategory } from '@/lib/moderation-defaults';
import ModerationPolicy from '@/models/ModerationPolicy';
import User from '@/models/User';

const CATEGORIES: ModerationCategory[] = [
  'minors', 'sexual', 'violence', 'self-harm', 'illegal', 'custom',
];

async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string };
    await connectDB();
    const user = await User.findById(payload.userId).select('role').lean<{ role: string }>();
    return user?.role === 'admin' ? payload : null;
  } catch {
    return null;
  }
}

function notFound() {
  return new NextResponse(null, { status: 404 });
}

export async function GET(req: NextRequest) {
  if (!await requireAdmin(req)) return notFound();
  return NextResponse.json(await getModerationPolicy(true));
}

export async function PUT(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return notFound();

  try {
    const body = await req.json() as Record<string, unknown>;
    const blockThreshold = Number(body.blockThreshold);
    const openaiReviewThreshold = Number(body.openaiReviewThreshold);
    const openaiTimeoutMs = Number(body.openaiTimeoutMs);

    if (!Number.isFinite(blockThreshold) || blockThreshold < 1 || blockThreshold > 1000) {
      return NextResponse.json({ error: '차단 점수는 1~1000이어야 합니다.' }, { status: 400 });
    }
    if (
      !Number.isFinite(openaiReviewThreshold)
      || openaiReviewThreshold < 0
      || openaiReviewThreshold >= blockThreshold
    ) {
      return NextResponse.json(
        { error: 'OpenAI 검토 점수는 0 이상, 차단 점수 미만이어야 합니다.' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(openaiTimeoutMs) || openaiTimeoutMs < 500 || openaiTimeoutMs > 5000) {
      return NextResponse.json({ error: 'OpenAI 제한시간은 500~5000ms여야 합니다.' }, { status: 400 });
    }
    if (!Array.isArray(body.terms) || body.terms.length > 500) {
      return NextResponse.json({ error: '검열 단어는 최대 500개까지 저장할 수 있습니다.' }, { status: 400 });
    }

    const seen = new Set<string>();
    const terms = [];
    for (const raw of body.terms) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const term = String(item.term ?? '').normalize('NFKC').trim().slice(0, 80);
      const weight = Number(item.weight);
      const category = String(item.category ?? 'custom') as ModerationCategory;
      if (!term || !Number.isFinite(weight) || weight < 1 || weight > 100) {
        return NextResponse.json({ error: '단어와 가중치(1~100)를 확인해주세요.' }, { status: 400 });
      }
      if (!CATEGORIES.includes(category)) {
        return NextResponse.json({ error: '잘못된 검열 분류입니다.' }, { status: 400 });
      }
      const duplicateKey = term.toLowerCase();
      if (seen.has(duplicateKey)) {
        return NextResponse.json({ error: `중복 단어: ${term}` }, { status: 400 });
      }
      seen.add(duplicateKey);
      terms.push({
        term,
        weight: Math.round(weight),
        category,
        enabled: item.enabled !== false,
      });
    }

    await ModerationPolicy.findOneAndUpdate(
      { key: 'default' },
      {
        $set: {
          enabled: body.enabled !== false,
          adminBypass: body.adminBypass === true,
          openaiEnabled: body.openaiEnabled !== false,
          blockThreshold: Math.round(blockThreshold),
          openaiReviewThreshold: Math.round(openaiReviewThreshold),
          openaiTimeoutMs: Math.round(openaiTimeoutMs),
          terms,
          updatedBy: admin.userId,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    invalidateModerationPolicyCache();
    console.info(JSON.stringify({
      event: 'moderation_policy_updated',
      adminUserId: admin.userId,
      termCount: terms.length,
    }));
    return NextResponse.json(await getModerationPolicy(true));
  } catch (error) {
    console.error('[admin/moderation]', error);
    return NextResponse.json({ error: '검열 정책 저장에 실패했습니다.' }, { status: 500 });
  }
}
