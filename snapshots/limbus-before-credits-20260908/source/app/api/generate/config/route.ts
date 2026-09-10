import { NextResponse } from 'next/server';
import { toPublicGenerationProfile } from '@/lib/generation-profile';
import { getActiveGenerationProfile } from '@/lib/generation-profile-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const profile = toPublicGenerationProfile(getActiveGenerationProfile());
    return NextResponse.json({ profile }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Generation profile config error:', error);
    return NextResponse.json({ error: '생성 모델 설정을 불러올 수 없습니다' }, { status: 503 });
  }
}
