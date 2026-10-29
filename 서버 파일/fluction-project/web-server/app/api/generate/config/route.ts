import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { getCreditAccount } from '@/lib/credits-engine';
import { getGenerationProfiles, toPublicGenerationProfile } from '@/lib/generation-profile';
import { getAvailableGenerationProfiles } from '@/lib/generation-profile-server';
import { getActiveGenerationEngine } from '@/lib/generation-engine-server';
import { isGenerationPaused } from '@/lib/generation-availability-server';
import { GPU_PAUSED_MESSAGE } from '@/lib/generation-availability';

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
  const engine = getActiveGenerationEngine();
  const profiles = getGenerationProfiles(engine);
  const profile = toPublicGenerationProfile(profiles.turbo);
  const availableProfiles = getAvailableGenerationProfiles(entitlement);
  const paused = await isGenerationPaused();
  return NextResponse.json({
    profile,
    engine,
    availableProfiles,
    profiles: Object.values(profiles).map(toPublicGenerationProfile),
    generationProfiles: Object.values(profiles).map(toPublicGenerationProfile),
    account,
    ai_paused: paused,
    availabilityMessage: paused ? GPU_PAUSED_MESSAGE : null,
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
