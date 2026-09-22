import sharp from 'sharp';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import {
  getCreditAccount, getCreditReservationByJobForUser,
  getCreditReservationForUser, refundCreditReservation,
} from '@/lib/credits-engine';
import { refundUsage, releaseSlot } from '@/lib/quota';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import GenerationRequest from '@/models/GenerationRequest';
import { readOriginal } from '@/lib/original-store';

const LB_URL = process.env.LB_URL || 'http://172.141.0.208:8000';
const LB_TOKEN = process.env.LB_SHARED_TOKEN || '';
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_ID = /^[a-f0-9]{32}$/;
const REFUND_WINDOW_MS = 10 * 60 * 1000;
const LB_FETCH_TIMEOUT_MS = Math.max(1000, Math.min(30000, Number(process.env.LB_FETCH_TIMEOUT_MS || 15000)));
type Location = { node: string; filename: string; subfolder: string; type: string };
type Health = 'healthy' | 'failed' | 'unverifiable';

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try { return await verifyToken(token) as { userId: string }; } catch { return null; }
}
const lbHeaders = (): HeadersInit => LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {};
async function verifyHealth(jobId: string, images: Location[]): Promise<Health> {
  try {
    if (await readOriginal(jobId, 0)) return 'healthy';
  } catch { return 'unverifiable'; }
  let status: Response;
  try {
    status = await fetch(LB_URL + '/jobs/' + encodeURIComponent(jobId), {
      headers: lbHeaders(), cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
    });
  } catch { return 'unverifiable'; }
  if (status.ok) {
    const job = await status.json() as { state?: string };
    if (job.state === 'failed' || job.state === 'cancelled') return 'failed';
    if (job.state !== 'done') return 'unverifiable';
  } else if (status.status !== 404) {
    return 'unverifiable';
  }
  if (!images.length) return 'failed';
  let missing = 0;
  for (const image of images) {
    let response: Response;
    try {
      response = await fetch(LB_URL + '/image?' + new URLSearchParams(image), {
        headers: lbHeaders(), cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
      });
    } catch { return 'unverifiable'; }
    if (response.ok) {
      try {
        const bytes = Buffer.from(await response.arrayBuffer());
        const metadata = await sharp(bytes, { failOn: 'error', animated: false }).metadata();
        await sharp(bytes, { failOn: 'error', animated: false }).stats();
        if (metadata.width && metadata.height && bytes.length >= 64) return 'healthy';
      } catch {
        missing += 1;
        continue;
      }
    }
    if (response.status >= 500) return 'unverifiable';
    missing += 1;
  }
  return missing === images.length ? 'failed' : 'unverifiable';
}
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  let requestId = '', jobId = '';
  try {
    const body = await req.json() as { requestId?: unknown; jobId?: unknown };
    requestId = typeof body.requestId === 'string' ? body.requestId.toLowerCase() : '';
    jobId = typeof body.jobId === 'string' ? body.jobId : '';
  } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  if ((!requestId || !REQUEST_ID.test(requestId)) && (!jobId || !JOB_ID.test(jobId))) {
    return NextResponse.json({ error: 'A valid requestId or jobId is required' }, { status: 400 });
  }
  await connectDB();
  const operation = requestId
    ? await getCreditReservationForUser(requestId, auth.userId)
    : await getCreditReservationByJobForUser(jobId, auth.userId);
  if (operation) {
    requestId = operation.operationId;
    if (jobId && operation.jobId !== jobId) {
      return NextResponse.json({ error: 'Job does not belong to request', code: 'OWNERSHIP_MISMATCH' }, { status: 404 });
    }
    jobId = operation.jobId || '';
  }
  const requestRow = await GenerationRequest.findOne({
    ...(requestId ? { operationId: requestId } : { jobId }), userId: auth.userId,
  }).lean<{ operationId: string; jobId: string | null }>();
  if (requestRow) {
    requestId = requestRow.operationId;
    if (jobId && requestRow.jobId !== jobId) {
      return NextResponse.json({ error: 'Job does not belong to request', code: 'OWNERSHIP_MISMATCH' }, { status: 404 });
    }
    jobId = requestRow.jobId || jobId;
  }
  const access = await GeneratedImageAccess.findOne({ jobId, userId: auth.userId })
    .lean<{ _id: unknown; jobId: string; images?: Location[]; createdAt: Date; refundedAt?: Date | null }>();
  if (!access || !jobId || access.jobId !== jobId) {
    return NextResponse.json({ error: 'Generation not found' }, { status: 404 });
  }
  if (Date.now() - new Date(access.createdAt).getTime() > REFUND_WINDOW_MS) {
    return NextResponse.json({ error: 'Refund verification window expired', code: 'REFUND_WINDOW_EXPIRED' }, { status: 410 });
  }
  const health = await verifyHealth(jobId, access.images || []);
  await GeneratedImageAccess.updateOne({ _id: access._id }, { $set: { refundCheckedAt: new Date() } });
  if (health === 'unverifiable') {
    return NextResponse.json({ error: 'Asset health cannot be verified yet', code: 'REFUND_UNVERIFIABLE' }, { status: 503 });
  }
  if (health === 'healthy') {
    return NextResponse.json({ error: 'Generated assets are healthy', code: 'REFUND_NOT_ELIGIBLE' }, { status: 409 });
  }
  if (operation) {
    if (operation.state !== 'committed' && operation.state !== 'refunded') {
      return NextResponse.json({ error: 'Generation is not refundable in its current state', code: 'INVALID_OPERATION_STATE' }, { status: 409 });
    }
    const result = await refundCreditReservation(operation.operationId);
    await releaseSlot(auth.userId, operation.operationId);
    await GeneratedImageAccess.updateOne(
      { jobId, userId: auth.userId },
      { $set: { refundedAt: new Date(), refundCheckedAt: new Date() } }
    );
    await GenerationRequest.updateOne(
      { operationId: operation.operationId, userId: auth.userId },
      { $set: { state: 'refunded', prompt: null, failureCode: 'ASSET_UNAVAILABLE', updatedAt: new Date() } }
    );
    return NextResponse.json({
      refunded: result.state === 'refunded',
      changed: result.changed,
      requestId: operation.operationId,
      jobId,
      account: await getCreditAccount(auth.userId),
    });
  }
  const claimed = await GeneratedImageAccess.updateOne(
    { jobId, userId: auth.userId, refundedAt: null },
    { $set: { refundedAt: new Date(), refundCheckedAt: new Date() } }
  );
  if (claimed.modifiedCount === 1) await refundUsage(auth.userId);
  return NextResponse.json({
    refunded: true,
    changed: claimed.modifiedCount === 1,
    requestId: null,
    jobId,
    legacy: true,
    account: await getCreditAccount(auth.userId),
  });
}
