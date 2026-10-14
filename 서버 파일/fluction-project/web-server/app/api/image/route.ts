// app/api/image/route.ts
//
// 로그인 사용자와 작업 소유자가 일치할 때만 LB에서 이미지를 받아 응답한다.
// admin도 본인 작업만 접근할 수 있으며, 본인 이미지의 워터마크만 우회한다.
// 모든 실패 → 404 통일 (정찰 정보 노출 방지)

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import { applyWatermark, buildPayload } from '@/lib/watermark';
import { readOriginal, readBoundedImage } from '@/lib/original-store';

const LB_URL = process.env.LB_URL || 'http://172.141.0.208:8000';
const LB_SHARED_TOKEN = process.env.LB_SHARED_TOKEN || '';
const NODE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const JOB_ID_PATTERN = /^[a-f0-9]{32}$/;

function notFound() {
  return new NextResponse(null, { status: 404 });
}

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    return await verifyToken(token) as { userId: string; username: string };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return notFound();

  const { searchParams } = new URL(req.url);
  const jobId = searchParams.get('job') || '';
  const imageIndexRaw = searchParams.get('image') || '0';
  if (!JOB_ID_PATTERN.test(jobId) || !/^\d{1,2}$/.test(imageIndexRaw)) return notFound();
  const imageIndex = Number(imageIndexRaw);
  if (imageIndex < 0 || imageIndex > 15) return notFound();

  // ─── admin 여부 확인 ───
  let isAdmin = false;
  let imageLocation: {
    filename: string;
    subfolder: string;
    type: string;
    node: string;
  } | null = null;
  let promptForWatermark = '';
  let originalStored = false;
  let generatedAt: Date | null = null;
  try {
    await connectDB();
    const [userDoc, access] = await Promise.all([
      User.findById(user.userId).lean<{ role: string }>(),
      GeneratedImageAccess.findOne({
        jobId,
        userId: user.userId,
        expiresAt: { $gt: new Date() },
      }).lean<{
        promptHash: string;
        originalStored?: boolean;
        deliveryVerifiedAt?: Date;
        createdAt: Date;
        images: Array<{ filename: string; subfolder: string; type: string; node: string }>;
      }>(),
    ]);
    if (!userDoc) return notFound();
    isAdmin = userDoc.role === 'admin';
    originalStored = access?.originalStored === true;
    imageLocation = access?.images?.[imageIndex] ?? null;
    promptForWatermark = access?.promptHash ?? '';
    generatedAt = access ? access.deliveryVerifiedAt || access.createdAt : null;
  } catch {
    return notFound();
  }
  if (!imageLocation) return notFound();

  const { filename, subfolder, type, node } = imageLocation;
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return notFound();
  }
  if (!NODE_ID_PATTERN.test(node)) return notFound();
  if (subfolder.includes('..') || subfolder.includes('\\')) return notFound();

  // ─── GPU에서 이미지 가져오기 ───
  const params = new URLSearchParams({ filename, subfolder, type, node });
  const imageUrl = `${LB_URL}/image?${params}`;

  try {
    const local = originalStored ? await readOriginal(jobId, imageIndex) : null;
    if (originalStored && !local) return notFound();
    const res = local ? null : await fetch(imageUrl, {
      headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (res && !res.ok) return notFound();

    const buffer = local || await readBoundedImage(res!);
    const contentType = local ? 'image/png' : res!.headers.get('content-type') || 'image/png';

    // ─── admin이면 raw 그대로, 일반 사용자는 워터마크 적용 ───
    let finalBuffer: Buffer = buffer;
    if (!isAdmin && contentType.includes('png')) {
      try {
        if (!generatedAt) return notFound();
        const payload = buildPayload(user.userId, promptForWatermark, generatedAt);
        finalBuffer = await applyWatermark(buffer, payload);
      } catch (e) {
        console.error('[image] watermark failed:', e);
        // 일반 사용자에게 원본이 유출되지 않도록 fail-closed.
        return notFound();
      }
    }

    return new NextResponse(new Uint8Array(finalBuffer), {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, no-store',
        ...(searchParams.get('download') === '1' ? { 'Content-Disposition': `attachment; filename="fluction-${jobId}-${imageIndex}.png"` } : {}),
      },
    });
  } catch (error) {
    console.error('Image proxy error:', error);
    return notFound();
  }
}
