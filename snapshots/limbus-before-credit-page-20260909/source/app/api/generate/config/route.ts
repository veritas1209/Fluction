import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getCreditAccount } from '@/lib/credits-engine';
import { GENERATION_PROFILES, toPublicGenerationProfile } from '@/lib/generation-profile';
import { getAvailableGenerationProfiles } from '@/lib/generation-profile-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  let account = null;
  const token = req.cookies.get('session')?.value;
  if (token) {
    try {
      const payload = await verifyToken(token) as { userId: string };
      await connectDB();
      account = await getCreditAccount(payload.userId);
    } catch {
      account = null;
    }
  }

  const entitlement = {
    role: account?.isAdmin ? 'admin' : 'user',
    proActive: account?.membership.active === true,
  };
  const profile = toPublicGenerationProfile(GENERATION_PROFILES.turbo);
  const availableProfiles = getAvailableGenerationProfiles(entitlement);
  return NextResponse.json({
    profile,
    availableProfiles,
    profiles: Object.values(GENERATION_PROFILES).map(toPublicGenerationProfile),
    generationProfiles: Object.values(GENERATION_PROFILES).map(toPublicGenerationProfile),
    account,
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
