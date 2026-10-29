import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { moderateText } from '@/lib/moderation';
import GenerationRequest from '@/models/GenerationRequest';
import User from '@/models/User';
import { moderationFailure } from '@/lib/generation-failure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const configured = process.env.GENERATION_PIPELINE_TOKEN || '';
  const provided = req.headers.get('X-Generation-Pipeline-Token') || '';
  if (configured.length < 64) {
    return NextResponse.json({ allowed: false, code: 'PIPELINE_AUTH_UNAVAILABLE' }, { status: 503 });
  }
  const expected = Buffer.from(configured);
  const actual = Buffer.from(provided);
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) {
    return NextResponse.json({ allowed: false, code: 'UNAUTHORIZED' }, { status: 403 });
  }
  try {
    if (Number(req.headers.get('content-length') || 0) > 131072) throw new SyntaxError();
    const text = await req.text();
    if (Buffer.byteLength(text) > 131072) throw new SyntaxError();
    const body = JSON.parse(text) as Record<string, unknown>;
    if (typeof body.prompt !== 'string' || !body.prompt.trim() || Array.from(body.prompt).length > 20000
      || typeof body.user_id !== 'string' || !/^[a-f0-9]{24}$/i.test(body.user_id)
      || typeof body.operation_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.operation_id)
      || typeof body.job_id !== 'string' || !/^[a-f0-9]{32}$/.test(body.job_id)) {
      throw new SyntaxError();
    }
    await connectDB();
    const row = await GenerationRequest.findOne({
      operationId: body.operation_id, userId: body.user_id, engine: 'flux3',
      state: { $in: ['submitting', 'accepted', 'verifying'] },
    }).select('jobId').lean<{ jobId: string | null }>();
    if (!row || (row.jobId && row.jobId !== body.job_id)) {
      return NextResponse.json({ allowed: false, code: 'REQUEST_NOT_ACTIVE' }, { status: 409 });
    }
    // Resolve privileges from the current database role, never from caller-supplied flags.
    // moderateText applies adminBypass only when both the role and policy allow it.
    const requester = await User.findById(body.user_id).select('role').lean<{ role: string }>();
    if (!requester) {
      return NextResponse.json({ allowed: false, code: 'REQUEST_NOT_ACTIVE' }, { status: 409 });
    }
    const result = await moderateText(body.prompt, {
      userId: body.user_id, isAdmin: requester.role === 'admin',
    });
    return NextResponse.json({
      allowed: result.ok && !result.moderationUnavailable,
      code: result.moderationUnavailable ? 'MODERATION_UNAVAILABLE'
        : result.ok ? 'ALLOW' : 'MODERATION_BLOCKED',
      ...(!result.ok ? { moderation: moderationFailure(result, 'expanded') } : {}),
    }, { status: result.moderationUnavailable ? 503 : 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const invalid = error instanceof SyntaxError;
    return NextResponse.json({ allowed: false, code: invalid ? 'INVALID_REQUEST' : 'MODERATION_UNAVAILABLE' },
      { status: invalid ? 400 : 503 });
  }
}
