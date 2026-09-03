// app/api/generate/route.ts
//
// 흐름:
//   1. 인증
//   2. (admin 제외) Moderation 검사 — 프롬프트 입력
//   3. 사용량/동시성 슬롯 획득
//   4. LB로 워크플로우 전송 → 이미지 URL 받기
//   5. 슬롯 해제 + 카운터 증가
//
// 이미지 워터마크는 /api/image 에서 응답 시점에 적용 (admin은 우회)

import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { tryAcquireSlot, commitUsage, releaseSlot, getUsageInfo } from '@/lib/quota';
import { moderateText, getBlockedReasonMessage } from '@/lib/moderation';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';

const LB_URL = process.env.LB_URL || 'http://172.141.0.208:8000';
const LB_SHARED_TOKEN = process.env.LB_SHARED_TOKEN || '';
const LB_JOB_TIMEOUT_MS = Math.max(
  60_000,
  Number(process.env.LB_JOB_TIMEOUT_MS || '360000') || 360_000
);
const LB_POLL_INTERVAL_MS = 1500;

function lbHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {}),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface LbJobStatus {
  job_id: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  result?: { status?: string; node?: string; images?: string[]; job_id?: string };
  error?: string;
}

interface ImageLocation {
  node: string;
  filename: string;
  subfolder: string;
  type: string;
}

const NODE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function parseLbImageUrl(value: string): ImageLocation | null {
  try {
    const parsed = new URL(value, 'http://lb.internal');
    if (parsed.pathname !== '/api/image') return null;
    const node = parsed.searchParams.get('node') || '';
    const filename = parsed.searchParams.get('filename') || '';
    const subfolder = parsed.searchParams.get('subfolder') || '';
    const type = parsed.searchParams.get('type') || 'output';
    if (!NODE_ID_PATTERN.test(node)) return null;
    if (!filename || filename.length > 255 || /[\\/]/.test(filename) || filename.includes('..')) {
      return null;
    }
    if (subfolder.length > 255 || subfolder.includes('..') || subfolder.includes('\\')) {
      return null;
    }
    if (type.length > 32) return null;
    return { node, filename, subfolder, type };
  } catch {
    return null;
  }
}

class LbJobError extends Error {}

async function waitForLbJob(jobId: string): Promise<NonNullable<LbJobStatus['result']>> {
  const deadline = Date.now() + LB_JOB_TIMEOUT_MS;
  let consecutiveTransportErrors = 0;

  while (Date.now() < deadline) {
    await delay(LB_POLL_INTERVAL_MS);
    try {
      const response = await fetch(`${LB_URL}/jobs/${encodeURIComponent(jobId)}`, {
        headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 404) throw new LbJobError('LB 작업을 찾을 수 없습니다');
        consecutiveTransportErrors += 1;
        if (consecutiveTransportErrors >= 10) {
          throw new LbJobError('LB 상태 조회가 반복 실패했습니다');
        }
        continue;
      }

      consecutiveTransportErrors = 0;
      const job = await response.json() as LbJobStatus;
      if (job.state === 'done' && job.result?.images?.length) return job.result;
      if (job.state === 'failed' || job.state === 'cancelled') {
        throw new LbJobError(job.error || `LB 작업이 ${job.state} 상태로 종료되었습니다`);
      }
    } catch (error) {
      if (error instanceof LbJobError) throw error;
      consecutiveTransportErrors += 1;
      if (consecutiveTransportErrors >= 10) {
        throw new LbJobError('LB 상태 조회가 반복 실패했습니다');
      }
    }
  }

  throw new LbJobError('LB 작업 대기 시간이 초과되었습니다');
}

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token);
    return payload as { userId: string; username: string };
  } catch {
    return null;
  }
}

// 워크플로우 JSON에서 텍스트 프롬프트 추출
// (CLIPTextEncode 노드의 text)
function extractPromptFromWorkflow(workflow: Record<string, unknown>): string {
  for (const node of Object.values(workflow)) {
    if (typeof node === 'object' && node && 'class_type' in node) {
      const n = node as Record<string, unknown>;
      if (n.class_type === 'CLIPTextEncode') {
        const inputs = n.inputs as Record<string, unknown> | undefined;
        if (inputs && typeof inputs.text === 'string') {
          return inputs.text;
        }
      }
    }
  }
  return '';
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  }

  await connectDB();

  // ─── admin 여부 확인 ───
  const userDoc = await User.findById(user.userId).lean<{ role: string }>();
  const isAdmin = userDoc?.role === 'admin';

  let promptText = '';
  try {
    const body = await req.json();
    const workflow = body.prompt;
    if (!workflow || typeof workflow !== 'object') {
      return NextResponse.json({ error: '잘못된 요청입니다' }, { status: 400 });
    }
    promptText = extractPromptFromWorkflow(workflow);

    // ─── Moderation 검사 ───
    // 관리자 우회 여부는 동적 정책의 adminBypass가 결정한다.
    if (promptText.trim()) {
      const mod = await moderateText(promptText, {
        userId: user.userId,
        isAdmin,
      });
      if (!mod.ok) {
        const moderationUnavailable = mod.moderationUnavailable === true;
        return NextResponse.json({
          error: getBlockedReasonMessage(mod.flaggedCategory ?? 'custom'),
          code: moderationUnavailable ? 'MODERATION_UNAVAILABLE' : 'MODERATION_BLOCKED',
        }, { status: moderationUnavailable ? 503 : 400 });
      }
    }

    // ─── 사용량/동시성 슬롯 획득 ───
    const quota = await tryAcquireSlot(user.userId);
    if (!quota.ok) {
      return NextResponse.json({
        error: quota.message,
        code: quota.reason,
        resetAt: quota.resetAt,
        usage: {
          dailyCount: quota.dailyCount,
          dailyLimit: quota.dailyLimit,
          isAdmin: quota.isAdmin,
        },
      }, { status: 429 });
    }

    // ─── LB 호출 ───
    try {
      const res = await fetch(`${LB_URL}/jobs`, {
        method: 'POST',
        headers: lbHeaders(),
        body: JSON.stringify({
          prompt: workflow,
          priority: quota.queuePriority,
        }),
      });
      const submitted = await res.json() as { job_id?: string; detail?: unknown; error?: string };

      if (!res.ok || !submitted.job_id) {
        await releaseSlot(user.userId);
        return NextResponse.json({
          error: typeof submitted.detail === 'string'
            ? submitted.detail
            : submitted.error || '이미지 작업 접수 실패',
          usage: {
            dailyCount: quota.dailyCount,
            dailyLimit: quota.dailyLimit,
            isAdmin: quota.isAdmin,
          },
        }, { status: res.status >= 400 && res.status < 600 ? res.status : 500 });
      }
      const jobId = submitted.job_id;

      // LB 재시작으로 연결이 끊겨도 job_id를 기준으로 영속 큐 결과를 다시 조회한다.
      const data = await waitForLbJob(jobId);

      const imageLocations = (data.images ?? [])
        .slice(0, 16)
        .map(parseLbImageUrl)
        .filter((item): item is ImageLocation => item !== null);
      if (imageLocations.length === 0) {
        throw new Error('LB 이미지 결과가 유효하지 않습니다');
      }

      await GeneratedImageAccess.create({
        jobId,
        userId: user.userId,
        promptHash: createHash('sha256').update(promptText).digest('hex'),
        images: imageLocations,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });

      await commitUsage(user.userId);

      // 갱신된 사용량
      const updated = await getUsageInfo(user.userId);

      const protectedImages = imageLocations.map((_, index) =>
        `/api/image?job=${encodeURIComponent(jobId)}&image=${index}`
      );

      return NextResponse.json({
        ...data,
        images: protectedImages,
        usage: updated ? {
          dailyCount: updated.dailyCount,
          dailyLimit: updated.dailyLimit,
          isAdmin: updated.isAdmin,
          resetAt: updated.resetAt,
        } : null,
      });
    } catch (error) {
      await releaseSlot(user.userId);
      console.error('Generate error:', error);
      return NextResponse.json({ error: '이미지 생성 중 오류가 발생했습니다' }, { status: 500 });
    }
  } catch (error) {
    console.error('Generate outer error:', error);
    return NextResponse.json({ error: '요청 처리 중 오류가 발생했습니다' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  }
  try {
    const res = await fetch(`${LB_URL}/status`, {
      headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
      cache: 'no-store',
    });
    const data = await res.json();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: '상태 확인 실패' }, { status: 500 });
  }
}
