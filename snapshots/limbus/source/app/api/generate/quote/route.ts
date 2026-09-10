import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { CreditDomainError, quoteGenerationCredits } from '@/lib/credits';
import { getCreditAccount } from '@/lib/credits-engine';
import { toPublicGenerationProfile } from '@/lib/generation-profile';
import {
  GenerationProfileAccessError,
  getAvailableGenerationProfiles,
  resolveGenerationProfile,
} from '@/lib/generation-profile-server';

export const runtime = 'nodejs';

const VALID_QUALITIES = ['low', 'medium', 'high'] as const;

function statusForCreditError(error: CreditDomainError): number {
  if (error.code === 'USER_NOT_FOUND') return 404;
  if (error.code === 'PRO_REQUIRED') return 403;
  if (error.code === 'INSUFFICIENT_CREDITS') return 402;
  if (error.code === 'OPERATION_CONFLICT' || error.code === 'INVALID_OPERATION_STATE') return 409;
  return 400;
}

export async function POST(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  try {
    const payload = await verifyToken(token) as { userId: string };
    const body = await req.json() as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const quality = body.quality;
    if (!prompt) return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    if (!VALID_QUALITIES.includes(quality as typeof VALID_QUALITIES[number])) {
      return NextResponse.json({ error: 'Unsupported quality' }, { status: 400 });
    }

    await connectDB();
    const account = await getCreditAccount(payload.userId);
    const entitlement = {
      role: account.isAdmin ? 'admin' : 'user',
      proActive: account.membership.active,
    };
    const resolved = resolveGenerationProfile(body.profile, body.steps, entitlement);
    const quote = quoteGenerationCredits({
      profile: resolved.profile.id,
      steps: resolved.steps,
      quality: quality as typeof VALID_QUALITIES[number],
      hasReferenceImage: body.hasReferenceImage === true,
      prompt,
    });
    return NextResponse.json({
      quote,
      cost: {
        total: quote.totalCredits,
        lines: quote.lines,
      },
      profile: toPublicGenerationProfile(resolved.profile),
      availableProfiles: getAvailableGenerationProfiles(entitlement),
      nominalCredits: quote.totalCredits,
      payableCredits: account.isAdmin ? 0 : quote.totalCredits,
      account,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof GenerationProfileAccessError) {
      return NextResponse.json({
        error: error.message,
        code: error.code,
        availableProfiles: error.availableProfiles,
      }, { status: error.code === 'GENERATION_PROFILE_FORBIDDEN' ? 403 : 409 });
    }
    if (error instanceof CreditDomainError) {
      return NextResponse.json({ error: error.message, code: error.code }, {
        status: statusForCreditError(error),
      });
    }
    if (error instanceof RangeError || error instanceof SyntaxError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[generate/quote]', error);
    return NextResponse.json({ error: 'Unable to quote generation' }, { status: 500 });
  }
}
