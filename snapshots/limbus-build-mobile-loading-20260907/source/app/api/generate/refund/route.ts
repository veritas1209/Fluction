import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import { getUsageInfo, refundUsage } from '@/lib/quota';

const JOB_ID_PATTERN = /^[a-f0-9]{32}$/;
const REFUND_WINDOW_MS = 10 * 60 * 1000;

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    return await verifyToken(token) as { userId: string; username: string };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  }

  let jobId = '';
  try {
    const body = await req.json() as { jobId?: unknown };
    jobId = typeof body.jobId === 'string' ? body.jobId : '';
  } catch {
    return NextResponse.json({ error: '잘못된 요청입니다' }, { status: 400 });
  }
  if (!JOB_ID_PATTERN.test(jobId)) {
    return NextResponse.json({ error: '잘못된 작업 ID입니다' }, { status: 400 });
  }

  await connectDB();

  // 문서를 원자적으로 제거해 동일 작업의 중복 환불과 이후 이미지 재접근을 막는다.
  const access = await GeneratedImageAccess.findOneAndDelete({
    jobId,
    userId: user.userId,
    createdAt: { $gt: new Date(Date.now() - REFUND_WINDOW_MS) },
  }).lean();

  if (!access) {
    return NextResponse.json({ error: '환불 가능한 작업을 찾을 수 없습니다' }, { status: 404 });
  }

  await refundUsage(user.userId);
  const usage = await getUsageInfo(user.userId);

  return NextResponse.json({
    refunded: true,
    usage: usage ? {
      dailyCount: usage.dailyCount,
      dailyLimit: usage.dailyLimit,
      isAdmin: usage.isAdmin,
      resetAt: usage.resetAt,
    } : null,
  });
}
