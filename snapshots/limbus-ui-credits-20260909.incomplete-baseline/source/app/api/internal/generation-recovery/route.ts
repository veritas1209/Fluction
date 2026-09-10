import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { reconcilePendingGenerationRequests } from '@/lib/generation-recovery-server';

export const runtime = 'nodejs';

type EndpointState = { running: boolean; lastStartedAt: number };
const STATE_KEY = Symbol.for('fluction.generation-recovery.endpoint');

function state(): EndpointState {
  const scope = globalThis as typeof globalThis & { [STATE_KEY]?: EndpointState };
  return scope[STATE_KEY] ||= { running: false, lastStartedAt: 0 };
}

function isAuthorized(req: NextRequest, secret: string) {
  const expected = Buffer.from('Bearer ' + secret);
  const actual = Buffer.from(req.headers.get('authorization') || '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function POST(req: NextRequest) {
  const secret = process.env.GENERATION_RECOVERY_TOKEN || '';
  if (Buffer.byteLength(secret, 'utf8') < 32 || !isAuthorized(req, secret)) {
    return new NextResponse(null, { status: 404 });
  }

  const endpointState = state();
  const minIntervalMs = Math.max(
    1000,
    Math.min(60000, Number(process.env.GENERATION_RECOVERY_MIN_INTERVAL_MS || 5000)),
  );
  const now = Date.now();
  if (endpointState.running) {
    return NextResponse.json({ accepted: false, reason: 'already-running' }, { status: 409 });
  }
  if (now - endpointState.lastStartedAt < minIntervalMs) {
    return NextResponse.json({ accepted: false, reason: 'rate-limited' }, {
      status: 429,
      headers: { 'Retry-After': String(Math.ceil(minIntervalMs / 1000)) },
    });
  }

  const requestedLimit = Number(new URL(req.url).searchParams.get('limit') || 25);
  const limit = Math.max(1, Math.min(100, Number.isFinite(requestedLimit) ? Math.trunc(requestedLimit) : 25));
  endpointState.running = true;
  endpointState.lastStartedAt = now;
  try {
    const summary = await reconcilePendingGenerationRequests(limit);
    return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
  } finally {
    endpointState.running = false;
  }
}
