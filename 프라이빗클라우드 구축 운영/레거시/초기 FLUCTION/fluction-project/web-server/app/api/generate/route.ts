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
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { tryAcquireSlot, commitUsage, releaseSlot, getUsageInfo } from '@/lib/quota';
import { moderateText, getBlockedReasonMessage } from '@/lib/moderation';

const LB_URL = 'http://172.141.0.208:8000';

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

    // ─── Moderation 검사 (admin 우회) ───
    if (!isAdmin && promptText.trim()) {
      const mod = await moderateText(promptText);
      if (!mod.ok && mod.flaggedCategory) {
        return NextResponse.json({
          error: getBlockedReasonMessage(mod.flaggedCategory),
          code: 'MODERATION_BLOCKED',
        }, { status: 400 });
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
      const res = await fetch(`${LB_URL}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow }),
      });
      const data = await res.json();

      if (!res.ok || !data.images) {
        await releaseSlot(user.userId);
        return NextResponse.json({
          error: data.detail || data.error || '이미지 생성 실패',
          usage: {
            dailyCount: quota.dailyCount,
            dailyLimit: quota.dailyLimit,
            isAdmin: quota.isAdmin,
          },
        }, { status: 500 });
      }

      await commitUsage(user.userId);

      // 갱신된 사용량
      const updated = await getUsageInfo(user.userId);

      // 이미지 URL에 prompt를 query parameter로 같이 전달
      // (워터마크에 prompt_hash 인코딩 용도)
      const imagesWithPrompt = (data.images as string[]).map((url) => {
        const sep = url.includes('?') ? '&' : '?';
        return `${url}${sep}p=${encodeURIComponent(promptText)}`;
      });

      return NextResponse.json({
        ...data,
        images: imagesWithPrompt,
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
    const res = await fetch(`${LB_URL}/status`);
    const data = await res.json();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: '상태 확인 실패' }, { status: 500 });
  }
}
