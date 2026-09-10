// app/api/image/route.ts
//
// GPU 서버에서 이미지를 받아 워터마크 적용 후 응답
// admin은 워터마크 우회 (raw 비교 테스트)
// 모든 실패 → 404 통일 (정찰 정보 노출 방지)

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { applyWatermark, buildPayload } from '@/lib/watermark';

const GPU_SERVERS = [
  'http://172.141.0.201:8188',
  'http://172.141.0.201:8189',
];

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
  const filename = searchParams.get('filename');
  const subfolder = searchParams.get('subfolder') || '';
  const type = searchParams.get('type') || 'output';
  const gpu = searchParams.get('gpu') || '0';
  const promptForWatermark = searchParams.get('p') || '';

  if (!filename) return notFound();
  // path traversal 방지
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return notFound();
  }
  const gpuIdx = parseInt(gpu);
  if (isNaN(gpuIdx) || gpuIdx < 0 || gpuIdx >= GPU_SERVERS.length) {
    return notFound();
  }

  // ─── admin 여부 확인 ───
  let isAdmin = false;
  try {
    await connectDB();
    const userDoc = await User.findById(user.userId).lean<{ role: string }>();
    isAdmin = userDoc?.role === 'admin';
  } catch {
    // DB 오류 시 일반 사용자로 취급 (안전한 쪽)
  }

  // ─── GPU에서 이미지 가져오기 ───
  const serverUrl = GPU_SERVERS[gpuIdx];
  const imageUrl = `${serverUrl}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder)}&type=${encodeURIComponent(type)}`;

  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return notFound();

    const buffer = Buffer.from(await res.arrayBuffer());
    const contentType = res.headers.get('content-type') || 'image/png';

    // ─── admin이면 raw 그대로, 일반 사용자는 워터마크 적용 ───
    let finalBuffer: Buffer = buffer;
    if (!isAdmin && contentType.includes('png')) {
      try {
        const payload = buildPayload(user.userId, promptForWatermark);
        finalBuffer = await applyWatermark(buffer, payload);
      } catch (e) {
        console.error('[image] watermark failed:', e);
        // 워터마크 실패 시 raw 반환 (이미지는 보여야 함)
        // 운영 정책: 실패 시 차라리 차단할까? — 일단 통과
        finalBuffer = buffer;
      }
    }

    return new NextResponse(new Uint8Array(finalBuffer), {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('Image proxy error:', error);
    return notFound();
  }
}
