import { createHash, randomInt } from 'crypto';
import sharp, { assertRasterSignature } from '@/lib/image-decoder';
import { originalRetentionDays } from '@/lib/retention-policy';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { moderateText } from '@/lib/moderation';
import { generationFailureResponse, moderationFailure, parseModerationFailure, storedGenerationFailure } from '@/lib/generation-failure';
import { GPU_PAUSED_MESSAGE, pausedGenerationResponse } from '@/lib/generation-availability';
import { isGenerationPaused } from '@/lib/generation-availability-server';
import { commitUsage, releaseSlot, tryAcquireSlot } from '@/lib/quota';
import { CreditDomainError, CreditQuote, quoteGenerationCredits } from '@/lib/credits';
import {
  attachCreditReservationJob, commitCreditReservation, getCreditAccount,
  getCreditReservationForUser, releaseFailedCreditReservation,
  refundCreditReservation, releaseCreditReservation, reserveGenerationCredits,
} from '@/lib/credits-engine';
import { GenerationEngine, GenerationProfile, getGenerationProfile, toPublicGenerationProfile } from '@/lib/generation-profile';
import { GenerationProfileAccessError, resolveGenerationProfile } from '@/lib/generation-profile-server';
import { recoverGenerationRequest } from '@/lib/generation-recovery-server';
import { buildFlux2ImageEditWorkflow, buildFlux2Workflow, getDimension, Quality, Ratio } from '@/lib/workflow';
import { buildFlux3Job } from '@/lib/flux3-workflow';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import GenerationRequest from '@/models/GenerationRequest';
import { checkOriginalCapacity, OriginalCapacityError, originalStoreEnabled, readBoundedImage, readOriginal } from '@/lib/original-store';
import { persistOriginalDelivery } from '@/lib/original-delivery';

export const runtime = 'nodejs';
const LB_URL = process.env.LB_URL || 'http://127.0.0.1:8000';
const LB_TOKEN = process.env.LB_SHARED_TOKEN || '';
const POLL_MS = 1500;
const TIMEOUT_MS = Math.max(60000, Number(process.env.LB_JOB_TIMEOUT_MS || 360000));
const LB_FETCH_TIMEOUT_MS = Math.max(1000, Math.min(30000, Number(process.env.LB_FETCH_TIMEOUT_MS || 15000)));
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NODE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const QUALITIES: Quality[] = ['low', 'medium', 'high'];
const PLACEHOLDER = '__FLUCTION_ASSET_0__';

type Location = { node: string; filename: string; subfolder: string; type: string };
type Parsed = {
  requestId: string; prompt: string; ratio: Ratio; quality: Quality;
  profile: unknown; steps: unknown; requestedSeed: number; file: File | null;
};
type Prepared = Parsed & {
  selected: GenerationProfile; resolvedSteps: number; seed: number;
  reference: Buffer | null; requestHash: string; hasReferenceImage: boolean;
};
type Job = {
  job_id: string; state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  result?: { images?: string[]; [key: string]: unknown }; error?: string;
};
class InputError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_REQUEST') { super(message); }
}
class PendingError extends Error {
  constructor(message: string, readonly jobId: string | null = null) { super(message); }
}
class TerminalError extends Error {
  constructor(message: string, readonly state: 'failed' | 'cancelled') { super(message); }
}
class RejectedError extends Error {
  constructor(message: string, readonly status: number, readonly code = 'GENERATION_REJECTED') { super(message); }
}
const headers = (contentType = 'application/json') => ({
  'Content-Type': contentType, ...(LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {}),
});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const requestKey = (userId: string, id: string) => digest(userId + '\0' + id);

async function auth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try { return await verifyToken(token) as { userId: string; username: string }; } catch { return null; }
}
function parseFields(x: Record<string, unknown>, file: File | null): Parsed {
  const requestId = typeof x.requestId === 'string' ? x.requestId.toLowerCase() : '';
  const prompt = typeof x.prompt === 'string' ? x.prompt.trim() : '';
  const seed = x.seed == null || x.seed === '' ? -1
    : typeof x.seed === 'string' && /^-?\d+$/.test(x.seed) ? Number(x.seed) : x.seed;
  if (!REQUEST_ID.test(requestId)) throw new InputError('requestId must be a UUID v4', 400, 'INVALID_REQUEST_ID');
  if (!prompt) throw new InputError('Prompt is required');
  if (Array.from(prompt).length > 2000) throw new InputError('Prompt is longer than 2000 Unicode code points');
  if (!RATIOS.includes(x.ratio as Ratio)) throw new InputError('Unsupported ratio');
  if (!QUALITIES.includes(x.quality as Quality)) throw new InputError('Unsupported quality');
  if (typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < -1 || seed > 0x7fffffff) throw new InputError('Unsupported seed');
  return {
    requestId, prompt, ratio: x.ratio as Ratio, quality: x.quality as Quality,
    profile: x.profile, steps: x.steps, requestedSeed: seed, file,
  };
}
async function parseRequest(req: NextRequest): Promise<Parsed> {
  if (Number(req.headers.get('content-length') || 0) > 16 * 1024 * 1024) throw new InputError('Reference image is too large', 413);
  const type = req.headers.get('content-type') || '';
  if (type.startsWith('multipart/form-data')) {
    const form = await req.formData();
    const value = form.get('referenceImage');
    const file = value instanceof File && value.size ? value : null;
    if (!file) throw new InputError('Reference image is required');
    return parseFields(Object.fromEntries(form.entries()), file);
  }
  if (!type.includes('application/json')) throw new InputError('Unsupported request format', 415);
  return parseFields(await req.json() as Record<string, unknown>, null);
}
async function normalize(file: File): Promise<Buffer> {
  if (file.size > 15 * 1024 * 1024) throw new InputError('Reference image is too large', 413);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new InputError('Unsupported reference image');
  const source = Buffer.from(await file.arrayBuffer());
  try {
    assertRasterSignature(source);
    const meta = await sharp(source, { failOn: 'error', limitInputPixels: 16777216, animated: false }).metadata();
    if (!meta.width || !meta.height || (meta.pages || 1) > 1 || !['jpeg','png','webp'].includes(meta.format || '')) throw new Error();
    return await sharp(source, { failOn: 'error', limitInputPixels: 16777216, animated: false })
      .rotate().resize({ width: 4096, height: 4096, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 8 }).toBuffer();
  } catch { throw new InputError('Reference image is damaged or unsupported'); }
}
async function prepare(userId: string, parsed: Parsed, selected: GenerationProfile, steps: number, retentionDays = 7): Promise<Prepared> {
  const reference = parsed.file ? await normalize(parsed.file) : null;
  const hash = digest(JSON.stringify({
    prompt: parsed.prompt, ratio: parsed.ratio, quality: parsed.quality,
    profile: selected.id, steps, requestedSeed: parsed.requestedSeed,
    referenceHash: reference ? digest(reference) : null,
    ...(selected.engine === 'flux3' ? { engine: 'flux3' } : {}),
  }));
  let row = await GenerationRequest.findOne({ operationId: parsed.requestId })
    .lean<{ userId: unknown; requestHash: string; resolvedSeed: number }>();
  if (!row) {
    try {
      row = await GenerationRequest.findOneAndUpdate({ operationId: parsed.requestId }, { $setOnInsert: {
        operationId: parsed.requestId, userId, state: 'prepared', promptHash: digest(parsed.prompt), prompt: parsed.prompt,
        requestHash: hash, profile: selected.id, engine: selected.engine, steps, ratio: parsed.ratio, quality: parsed.quality,
        requestedSeed: parsed.requestedSeed, resolvedSeed: parsed.requestedSeed < 0 ? randomInt(0, 0x80000000) : parsed.requestedSeed,
        hasReferenceImage: !!reference, referenceHash: reference ? digest(reference) : null,
        images: [], retentionDays, createdAt: new Date(), updatedAt: new Date(),
      } }, { upsert: true, returnDocument: 'after' })
        .lean<{ userId: unknown; requestHash: string; resolvedSeed: number }>();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
      row = await GenerationRequest.findOne({ operationId: parsed.requestId })
        .lean<{ userId: unknown; requestHash: string; resolvedSeed: number }>();
    }
  }
  if (!row || String(row.userId) !== userId || row.requestHash !== hash) {
    throw new InputError('requestId was used for another request', 409, 'REQUEST_ID_CONFLICT');
  }
  return { ...parsed, selected, resolvedSteps: steps, seed: row.resolvedSeed, reference, requestHash: hash, hasReferenceImage: !!reference };
}
function location(value: string): Location | null {
  try {
    const u = new URL(value, 'http://lb');
    const node = u.searchParams.get('node') || '', filename = u.searchParams.get('filename') || '';
    const subfolder = u.searchParams.get('subfolder') || '', type = u.searchParams.get('type') || 'output';
    if (u.pathname !== '/api/image' || !NODE_ID.test(node) || !filename || /[\\/]/.test(filename)
      || filename.includes('..') || subfolder.includes('..') || subfolder.includes('\\')) return null;
    return { node, filename, subfolder, type };
  } catch { return null; }
}
async function jobById(id: string): Promise<Job> {
  try {
    const res = await fetch(LB_URL + '/jobs/' + encodeURIComponent(id), {
      headers: LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {}, cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
    });
    if (res.status === 404) throw new PendingError('Job status expired', id);
    if (!res.ok) throw new PendingError('Job status is temporarily unavailable', id);
    return res.json() as Promise<Job>;
  } catch (error) {
    if (error instanceof PendingError) throw error;
    throw new PendingError('Job status is temporarily unavailable', id);
  }
}
async function jobByKey(key: string): Promise<Job | null> {
  try {
    const res = await fetch(LB_URL + '/jobs/by-request/' + key, {
      headers: LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {}, cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new PendingError('Recovery lookup is temporarily unavailable');
    return res.json() as Promise<Job>;
  } catch (error) {
    if (error instanceof PendingError) throw error;
    throw new PendingError('Recovery lookup is temporarily unavailable');
  }
}
async function waitJob(id: string) {
  const end = Date.now() + TIMEOUT_MS;
  while (Date.now() < end) {
    const job = await jobById(id);
    if (job.state === 'done') return job.result || {};
    if (job.state === 'failed' || job.state === 'cancelled') throw new TerminalError(job.error || 'Generation failed', job.state);
    await pause(POLL_MS);
  }
  throw new PendingError('Generation is still processing', id);
}
async function upload(image: Buffer) {
  const res = await fetch(LB_URL + '/assets', { method: 'POST', headers: headers('image/png'), body: new Uint8Array(image), signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS) });
  const data = await res.json().catch(() => ({})) as { asset_id?: string; detail?: string };
  if (!res.ok || !data.asset_id) throw new RejectedError(data.detail || 'Reference upload failed', res.status);
  return data.asset_id;
}
async function submit(userId: string, input: Prepared, priority: number): Promise<string> {
  const key = requestKey(userId, input.requestId);
  const found = await jobByKey(key);
  if (found) return found.job_id;
  let asset: string | null;
  let workflow: Record<string, unknown>;
  try {
    asset = input.reference ? await upload(input.reference) : null;
    const size = getDimension(input.ratio, input.quality);
    const args = { prompt: input.prompt, width: size.width, height: size.height,
      steps: input.resolvedSteps, seed: input.seed, profile: input.selected.id };
    workflow = input.selected.engine === 'flux3'
      ? buildFlux3Job({ ...args, referenceImage: asset ? PLACEHOLDER : undefined,
          operationId: input.requestId, userId })
      : asset
        ? buildFlux2ImageEditWorkflow({ ...args, referenceImage: PLACEHOLDER })
        : buildFlux2Workflow(args);
  } catch (error) {
    if (error instanceof RejectedError) throw error;
    throw new RejectedError('Generation could not be prepared for submission', 502);
  }
  const fenced = await GenerationRequest.updateOne(
    { operationId: input.requestId, userId, state: 'dispatching', dispatchFenceVersion: 1 },
    { $set: { state: 'submitting', updatedAt: new Date() } },
  );
  if (fenced.modifiedCount !== 1) {
    throw new PendingError('Generation submission was fenced by recovery');
  }
  try {
    const res = await fetch(LB_URL + '/jobs', { method: 'POST', headers: headers(), body: JSON.stringify({
      prompt: workflow, priority, assets: asset ? [asset] : [],
      idempotency_key: key,
      request_fingerprint: digest(JSON.stringify({ requestHash: input.requestHash, seed: input.seed, workflow })),
    }), signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS) });
    const data = await res.json().catch(() => ({})) as { job_id?: string; detail?: string | { code?: string }; error?: string };
    if (res.ok && data.job_id) return data.job_id;
    if (res.status === 503 && typeof data.detail === 'object' && data.detail?.code === 'AI_PAUSED') {
      throw new RejectedError(GPU_PAUSED_MESSAGE, 503, 'AI_PAUSED');
    }
    if (res.status >= 400 && res.status < 500) {
      throw new RejectedError(typeof data.detail === 'string' ? data.detail : data.error || 'Submission rejected', res.status);
    }
    const recovered = await jobByKey(key).catch(() => null);
    if (recovered) return recovered.job_id;
    throw new PendingError('Submission outcome is being recovered');
  } catch (error) {
    if (error instanceof RejectedError) throw error;
    const recovered = await jobByKey(key).catch(() => null);
    if (recovered) return recovered.job_id;
    throw new PendingError('Submission outcome is being recovered');
  }
}
async function verifyImages(items: Location[], jobId: string) {
  if (!items.length) throw new TerminalError('No usable images were returned', 'failed');
  const originals: Buffer[] = [];
  for (const item of items) {
    const stored = await readOriginal(jobId, originals.length);
    if (stored) { originals.push(stored); continue; }
    let res: Response;
    try {
      res = await fetch(LB_URL + '/image?' + new URLSearchParams(item), {
        headers: LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {}, cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
      });
    } catch { throw new PendingError('Image verification is temporarily unavailable'); }
    if (res.status >= 500) throw new PendingError('Image verification is temporarily unavailable');
    if (!res.ok) throw new TerminalError('Generated image is unavailable', 'failed');
    const bytes = await readBoundedImage(res);
    try {
      const meta = await sharp(bytes, { failOn: 'error', animated: false, limitInputPixels: 16777216 }).metadata();
      await sharp(bytes, { failOn: 'error', animated: false, limitInputPixels: 16777216 }).stats();
      if (!meta.width || !meta.height || meta.format !== 'png' || bytes.length < 64) throw new Error();
    } catch { throw new TerminalError('Generated image is invalid', 'failed'); }
    originals.push(bytes);
  }
  return originals;
}
async function finish(userId: string, input: Prepared, id: string, result: Record<string, unknown>, quote: CreditQuote) {
  const items = ((result.images as string[] | undefined) || []).slice(0, 16)
    .map(location).filter((x): x is Location => !!x);
  let expiresAt: Date;
  try {
    const bytes = await verifyImages(items, id);
    expiresAt = await persistOriginalDelivery(userId, input.requestId, id, bytes);
  } catch (error) {
    if (error instanceof TerminalError || error instanceof OriginalCapacityError) {
      await commitCreditReservation(input.requestId);
      await refundCreditReservation(input.requestId);
      await releaseSlot(userId, input.requestId);
      await GenerationRequest.updateOne({ operationId: input.requestId, userId },
        { $set: { state: 'refunded', prompt: null, failureCode: 'ARTIFACT_INVALID', updatedAt: new Date() } });
      throw new InputError(error.message, 502, 'GENERATION_TECHNICAL_FAILURE');
    }
    throw error;
  }
  await GeneratedImageAccess.findOneAndUpdate({ jobId: id, userId }, { $setOnInsert: {
    jobId: id, userId, promptHash: digest(input.prompt), images: items,
    deliveryVerifiedAt: new Date(), expiresAt, originalStored: originalStoreEnabled(), createdAt: new Date(),
  } }, { upsert: true });
  await commitCreditReservation(input.requestId);
  await GenerationRequest.updateOne({ operationId: input.requestId, userId }, { $set: {
    jobId: id, state: 'delivered', images: items, prompt: null, deliveryVerifiedAt: new Date(), updatedAt: new Date(),
  } });
  await commitUsage(userId, input.requestId);
  await GenerationRequest.updateOne(
    { operationId: input.requestId, userId, usageFinalizedAt: null },
    { $set: { usageFinalizedAt: new Date(), updatedAt: new Date() } },
  );
  const account = await getCreditAccount(userId);
  const operation = await getCreditReservationForUser(input.requestId, userId);
  return {
    ...result, requestId: input.requestId, job_id: id,
    images: items.map((_, i) => '/api/image?job=' + encodeURIComponent(id) + '&image=' + i),
    mode: input.hasReferenceImage ? 'image' : 'text',
    generation: { profile: toPublicGenerationProfile(input.selected), steps: input.resolvedSteps, seed: input.seed, credits: quote.totalCredits },
    expiresAt, quote, nominalCredits: quote.totalCredits, payableCredits: operation?.adminExempt ? 0 : quote.totalCredits, account,
  };
}
type StoredRequest = {
  operationId: string; userId: unknown; requestHash: string; prompt: string;
  profile: 'turbo' | 'base-dev'; engine?: GenerationEngine; steps: number; ratio: Ratio; quality: Quality;
  requestedSeed: number; resolvedSeed: number; hasReferenceImage: boolean;
  state: string; jobId: string | null; images: Location[];
  failureCode?: string | null;
};
async function requestFailure(row: StoredRequest, creditSettled = true) {
  if (row.failureCode === 'AI_PAUSED') return { ...pausedGenerationResponse(), ...(creditSettled ? {
    error: GPU_PAUSED_MESSAGE + ' 최종 차감된 크레딧은 없습니다.',
  } : {}) };
  if (parseModerationFailure(row.failureCode)) return generationFailureResponse(row.failureCode, creditSettled);
  // Read old broker failures too, without rewriting historical requests or guessing categories.
  if (row.jobId) {
    const job = await jobById(row.jobId).catch(() => null);
    if (parseModerationFailure(job?.error)) return generationFailureResponse(job?.error, creditSettled);
  }
  return generationFailureResponse(row.failureCode, creditSettled);
}
async function replayDelivered(userId: string, row: StoredRequest, quote: CreditQuote, adminExempt: boolean) {
  const access = row.jobId ? await GeneratedImageAccess.findOne({
    jobId: row.jobId, userId, expiresAt: { $gt: new Date() },
  }).lean() : null;
  if (!access) throw new InputError('Generated result access has expired', 410, 'RESULT_EXPIRED');
  const account = await getCreditAccount(userId);
  return {
    requestId: row.operationId, job_id: row.jobId, state: 'done',
    images: row.images.map((_, i) => '/api/image?job=' + encodeURIComponent(row.jobId!) + '&image=' + i),
    mode: row.hasReferenceImage ? 'image' : 'text',
    generation: { profile: toPublicGenerationProfile(getGenerationProfile(row.profile, row.engine ?? 'flux2')),
      steps: row.steps, seed: row.resolvedSeed, credits: quote.totalCredits },
    expiresAt: access.expiresAt, quote, nominalCredits: quote.totalCredits, payableCredits: adminExempt ? 0 : quote.totalCredits, account,
  };
}
export async function POST(req: NextRequest) {
  const user = await auth(req);
  if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  let parsed: Parsed;
  try { parsed = await parseRequest(req); } catch (error) {
    const e = error instanceof InputError ? error : new InputError('Invalid request');
    return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  }
  let input: Prepared | null = null;
  let knownJobId: string | null = null;
  try {
    await connectDB();
    const existing = await GenerationRequest.findOne({ operationId: parsed.requestId }).lean<StoredRequest>();
    if (existing && String(existing.userId) !== user.userId) {
      throw new InputError('Generation request not found', 404, 'NOT_FOUND');
    }
    if (!existing && await isGenerationPaused() === true) {
      return NextResponse.json({ ...pausedGenerationResponse(true), requestId: parsed.requestId },
        { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } });
    }
    const account = await getCreditAccount(user.userId);
    if (!existing || existing.state === 'prepared') await checkOriginalCapacity();
    if (existing) {
      const requestedProfile = parsed.profile === undefined || parsed.profile === null || parsed.profile === ''
        ? 'turbo' : parsed.profile;
      const profile = getGenerationProfile(existing.profile, existing.engine ?? 'flux2');
      const requestedSteps = parsed.steps === undefined || parsed.steps === null || parsed.steps === ''
        ? profile.defaultSteps
        : typeof parsed.steps === 'number' && Number.isInteger(parsed.steps)
          ? parsed.steps
          : typeof parsed.steps === 'string' && /^\d+$/.test(parsed.steps)
            ? Number(parsed.steps)
            : Number.NaN;
      if (requestedProfile !== existing.profile || requestedSteps !== existing.steps) {
        throw new InputError('requestId was used for another profile or step count', 409, 'REQUEST_ID_CONFLICT');
      }
    }
    if (existing && ['released', 'refunded', 'failed'].includes(existing.state)) {
      const failure = await requestFailure(existing, false);
      if (failure.code === 'MODERATION_BLOCKED' || failure.code === 'MODERATION_UNAVAILABLE' || failure.code === 'AI_PAUSED') {
        return NextResponse.json({ ...failure, terminal: true, requestId: parsed.requestId, account }, { status: 409 });
      }
      return NextResponse.json({
        error: 'Request is closed; use a new requestId',
        code: 'REQUEST_CLOSED',
        requestId: parsed.requestId,
        account,
      }, { status: 409 });
    }
    const selected = existing
      ? { profile: getGenerationProfile(existing.profile, existing.engine ?? 'flux2'), steps: existing.steps }
      : resolveGenerationProfile(parsed.profile, parsed.steps, {
          role: account.isAdmin ? 'admin' : 'user', proActive: account.membership.active,
        });
    if (!existing) {
      const mod = await moderateText(parsed.prompt, { userId: user.userId, isAdmin: account.isAdmin });
      if (!mod.ok) {
        const unavailable = mod.moderationUnavailable === true;
        return NextResponse.json({
          ...generationFailureResponse(moderationFailure(mod, 'input')),
          noSubmission: true,
        }, { status: unavailable ? 503 : 400 });
      }
    }
    input = await prepare(user.userId, parsed, selected.profile, selected.steps, originalRetentionDays(account.membership.active || account.isAdmin));
    const quote = quoteGenerationCredits({
      profile: input.selected.id, steps: input.resolvedSteps, quality: input.quality,
      hasReferenceImage: input.hasReferenceImage, prompt: input.prompt,
    });
    let reservation = await getCreditReservationForUser(input.requestId, user.userId);
    let admissionOwner = false;
    if (existing?.state === 'delivered' && reservation?.state === 'committed') {
      await commitUsage(user.userId, input.requestId);
      await GenerationRequest.updateOne(
        { operationId: input.requestId, userId: user.userId, usageFinalizedAt: null },
        { $set: { usageFinalizedAt: new Date(), updatedAt: new Date() } },
      );
      return NextResponse.json(await replayDelivered(user.userId, existing, quote, reservation.adminExempt));
    }
    if (existing?.state === 'prepared') {
      const mod = await moderateText(input.prompt, { userId: user.userId, isAdmin: account.isAdmin });
      if (!mod.ok) {
        const unavailable = mod.moderationUnavailable === true;
        if (unavailable) {
          await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'prepared', jobId: null },
            { $set: { prompt: null, updatedAt: new Date() } },
          );
        } else {
          const fenced = await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'prepared', jobId: null },
            { $set: { state: 'closing', prompt: null, failureCode: storedGenerationFailure(moderationFailure(mod, 'input')), updatedAt: new Date() } },
          );
          if (fenced.modifiedCount !== 1) {
            throw new PendingError('Another request worker advanced this generation');
          }
          const currentReservation = await getCreditReservationForUser(input.requestId, user.userId);
          if (currentReservation?.state === 'reserved' && !currentReservation.jobId) {
            await releaseCreditReservation(input.requestId);
          }
          await releaseSlot(user.userId, input.requestId);
          await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'closing' },
            { $set: { state: 'released', updatedAt: new Date() } },
          );
        }
        return NextResponse.json({
          ...generationFailureResponse(moderationFailure(mod, 'input'), !unavailable),
          ...(unavailable ? {} : { terminal: true }),
        }, { status: unavailable ? 503 : 400 });
      }
    }
    if (!reservation) {
      const admitted = await GenerationRequest.updateOne(
        { operationId: input.requestId, userId: user.userId, state: 'prepared', jobId: null },
        { $set: { state: 'reserved', updatedAt: new Date() } },
      );
      if (admitted.modifiedCount !== 1) {
        throw new PendingError('Another request worker owns generation admission');
      }
      admissionOwner = true;
      try {
        reservation = await reserveGenerationCredits({ userId: user.userId, operationId: input.requestId, quote });
      } catch (error) {
        const fenced = await GenerationRequest.updateOne(
          { operationId: input.requestId, userId: user.userId, state: 'reserved', jobId: null },
          { $set: { state: 'closing', failureCode: 'ADMISSION_FAILED', updatedAt: new Date() } },
        );
        if (fenced.modifiedCount === 1) {
          const currentReservation = await getCreditReservationForUser(input.requestId, user.userId);
          if (currentReservation?.state === 'reserved' && !currentReservation.jobId) {
            await releaseCreditReservation(input.requestId);
          }
          await releaseSlot(user.userId, input.requestId);
          await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'closing' },
            { $set: { state: 'released', prompt: null, updatedAt: new Date() } },
          );
        }
        throw error;
      }
    }
    if (admissionOwner && reservation.state === 'reserved' && !reservation.jobId) {
      const retained = await GenerationRequest.updateOne(
        { operationId: input.requestId, userId: user.userId, state: 'reserved', jobId: null },
        { $set: { updatedAt: new Date() } },
      );
      if (retained.modifiedCount !== 1) {
        const currentReservation = await getCreditReservationForUser(input.requestId, user.userId);
        if (currentReservation?.state === 'reserved' && !currentReservation.jobId) {
          await releaseCreditReservation(input.requestId);
        }
        await releaseSlot(user.userId, input.requestId);
        await GenerationRequest.updateOne(
          { operationId: input.requestId, userId: user.userId, state: 'closing', jobId: null },
          { $set: { state: 'released', prompt: null, failureCode: 'ADMISSION_FENCED', updatedAt: new Date() } },
        );
        throw new PendingError('Generation admission was fenced by recovery');
      }
    }    if (reservation.state === 'released' || reservation.state === 'refunded') {
      await releaseSlot(user.userId, input.requestId);
      await GenerationRequest.updateOne(
        { operationId: input.requestId, userId: user.userId, state: { $nin: ['released', 'refunded'] } },
        { $set: { state: reservation.state, prompt: null, updatedAt: new Date() } }
      );
      return NextResponse.json({ error: 'Request is closed; use a new requestId', code: 'REQUEST_CLOSED',
        requestId: input.requestId, account: reservation.account }, { status: 409 });
    }
    if (!reservation.jobId && !['accepted', 'verifying'].includes(existing?.state || '')) {
      if (!admissionOwner) {
        throw new PendingError('Generation admission is being recovered');
      }
      const effectiveRole = account.isAdmin ? 'admin' : account.membership.active ? 'pro' : 'user';
      const admission = await tryAcquireSlot(user.userId, effectiveRole, input.requestId);
      if (!admission.ok) {
        await releaseCreditReservation(input.requestId);
        await GenerationRequest.updateOne({ operationId: input.requestId, userId: user.userId },
          { $set: { state: 'released', prompt: null, failureCode: 'CONCURRENCY_LIMIT', updatedAt: new Date() } });
        return NextResponse.json({ error: admission.message, code: admission.reason }, { status: 429 });
      }
    }
    knownJobId = reservation.jobId || existing?.jobId || null;
    if (!knownJobId) {
      const claimed = await GenerationRequest.updateOne(
        {
          operationId: input.requestId,
          userId: user.userId,
          jobId: null,
          state: 'reserved',
        },
        { $set: { state: 'dispatching', dispatchFenceVersion: 1, updatedAt: new Date() } },
      );
      if (claimed.modifiedCount === 0) {
        const current = await GenerationRequest.findOne(
          { operationId: input.requestId, userId: user.userId },
        ).select('state jobId').lean<{ state: string; jobId: string | null }>();
        if (current?.state === 'closing' && !current.jobId) {
          const currentReservation = await getCreditReservationForUser(input.requestId, user.userId);
          if (currentReservation?.state === 'reserved' && !currentReservation.jobId) {
            await releaseCreditReservation(input.requestId);
          }
          await releaseSlot(user.userId, input.requestId);
          await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'closing', jobId: null },
            { $set: { state: 'released', prompt: null, failureCode: 'DISPATCH_FENCED', updatedAt: new Date() } },
          );
        }
        throw new PendingError('Another request worker is submitting this generation');
      }
      knownJobId = await submit(user.userId, input, account.isAdmin ? 20 : account.membership.active ? 10 : 0);
      await GenerationRequest.updateOne({ operationId: input.requestId, userId: user.userId },
        { $set: { jobId: knownJobId, state: 'accepted', updatedAt: new Date() } });
      await attachCreditReservationJob(input.requestId, knownJobId);
    }
    if (req.headers.get('prefer') === 'respond-async') return NextResponse.json({
      pending: true, terminal: false, requestId: input.requestId, job_id: knownJobId,
      account: await getCreditAccount(user.userId),
    }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json(await finish(user.userId, input, knownJobId, await waitJob(knownJobId), quote));
  } catch (error) {
    if (error instanceof GenerationProfileAccessError) {
      return NextResponse.json({ error: error.message, code: error.code, availableProfiles: error.availableProfiles },
        { status: error.code.endsWith('FORBIDDEN') ? 403 : 409 });
    }
    if (error instanceof CreditDomainError) {
      if (knownJobId && input) {
        return NextResponse.json({
          pending: true, terminal: false, code: 'GENERATION_RECOVERY_REQUIRED',
          requestId: input.requestId, jobId: knownJobId, error: error.message,
        }, { status: 202 });
      }
      const status = error.code === 'INSUFFICIENT_CREDITS' ? 402 : error.code === 'PRO_REQUIRED' ? 403
        : error.code === 'USER_NOT_FOUND' ? 404 : 409;
      return NextResponse.json({ error: error.message, code: error.code }, { status });
    }
    if (error instanceof TerminalError && input) {
      await releaseFailedCreditReservation(input.requestId);
      await releaseSlot(user.userId, input.requestId);
      await GenerationRequest.updateOne({ operationId: input.requestId, userId: user.userId },
        { $set: { state: 'failed', prompt: null, failureCode: storedGenerationFailure(error.message, error.state.toUpperCase()), updatedAt: new Date() } });
      const failure = generationFailureResponse(error.message);
      return NextResponse.json({ ...failure,
        requestId: input.requestId, terminal: true }, { status: failure.code === 'MODERATION_BLOCKED' ? 400 : failure.code === 'MODERATION_UNAVAILABLE' ? 503 : 502 });
    }
    if (error instanceof RejectedError) {
      if (input && !knownJobId) {
        const fenced = await GenerationRequest.updateOne(
          { operationId: input.requestId, userId: user.userId,
            state: { $in: ['dispatching', 'submitting'] }, jobId: null },
          { $set: { state: 'closing', failureCode: error.code === 'AI_PAUSED' ? 'AI_PAUSED' : 'LB_REJECTED', updatedAt: new Date() } },
        );
        if (fenced.modifiedCount !== 1) {
          return NextResponse.json({
            pending: true, terminal: false, code: 'GENERATION_PENDING', requestId: input.requestId,
            jobId: null, error: 'Generation rejection raced with recovery',
          }, { status: 202 });
        }
        const op = await getCreditReservationForUser(input.requestId, user.userId);
        if (op?.state === 'reserved' && !op.jobId) {
          await releaseCreditReservation(input.requestId);
          await releaseSlot(user.userId, input.requestId);
          await GenerationRequest.updateOne(
            { operationId: input.requestId, userId: user.userId, state: 'closing' },
            { $set: { state: 'released', prompt: null, failureCode: error.code === 'AI_PAUSED' ? 'AI_PAUSED' : 'LB_REJECTED', updatedAt: new Date() } },
          );
        } else {
          return NextResponse.json({
            pending: true, terminal: false, code: 'GENERATION_RECOVERY_REQUIRED', requestId: input.requestId,
            jobId: op?.jobId || null, error: 'Generation rejection state is being recovered',
          }, { status: 202 });
        }
      }
      return NextResponse.json(error.code === 'AI_PAUSED' ? pausedGenerationResponse(true)
        : { error: error.message, code: error.code, terminal: true },
        { status: error.status >= 400 && error.status < 600 ? error.status : 500 });
    }
    if (error instanceof PendingError) return NextResponse.json({
      pending: true, terminal: false, code: 'GENERATION_PENDING', requestId: input?.requestId,
      jobId: knownJobId || error.jobId, error: error.message,
    }, { status: 202 });
    if (error instanceof OriginalCapacityError) return NextResponse.json({ error: error.message, code: 'STORAGE_FULL' }, { status: 503 });
    if (error instanceof InputError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error('[generate]', error);
    return NextResponse.json({
      error: 'Generation state is being recovered', code: 'GENERATION_RECOVERY_REQUIRED',
      requestId: input?.requestId, jobId: knownJobId, terminal: false,
    }, { status: 202 });
  }
}
export async function GET(req: NextRequest) {
  const user = await auth(req);
  if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('requestId');
  if (!id) {
    try {
      const res = await fetch(LB_URL + '/status', {
        headers: LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {}, cache: 'no-store', signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
      });
      const data = await res.json();
      return NextResponse.json({ queue_length: data.queue_length,
        ai_paused: typeof data.ai_paused === 'boolean' ? data.ai_paused : null,
        availabilityMessage: data.ai_paused === true ? GPU_PAUSED_MESSAGE : null,
        estimated_wait_seconds: data.estimated_wait_seconds ?? null,
        wait_estimate_excludes_generation: true }, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
    } catch { return NextResponse.json({ error: 'Status unavailable' }, { status: 503 }); }
  }
  if (!REQUEST_ID.test(id)) return NextResponse.json({ error: 'Invalid requestId' }, { status: 400 });
  try {
    await connectDB();
    let row = await GenerationRequest.findOne({ operationId: id, userId: user.userId }).lean<StoredRequest>();
    if (!row) return NextResponse.json({ error: 'Generation request not found' }, { status: 404 });
    await recoverGenerationRequest(id, user.userId);
    row = await GenerationRequest.findOne({ operationId: id, userId: user.userId }).lean<StoredRequest>();
    const op = await getCreditReservationForUser(id, user.userId);
    if (!row) return NextResponse.json({ error: 'Generation request not found' }, { status: 404 });
    if (!op) {
      const terminal = ['released', 'refunded', 'failed'].includes(row.state);
      return NextResponse.json({
        pending: !terminal, terminal, requestId: id, jobId: row.jobId,
        operationState: null, jobState: null, resultState: row.state,
        ...(terminal ? await requestFailure(row) : { code: 'GENERATION_PENDING' }),
      });
    }
    if (op.state === 'released' || op.state === 'refunded') {
      await releaseSlot(user.userId, id);
      await GenerationRequest.updateOne(
        { operationId: id, userId: user.userId, state: { $nin: ['released', 'refunded'] } },
        { $set: { state: op.state, prompt: null, updatedAt: new Date() } }
      );
      return NextResponse.json({
        pending: false, terminal: true, requestId: id, jobId: op.jobId,
        operationState: op.state, jobState: null, resultState: op.state,
        quote: op.quote, account: op.account,
        ...(await requestFailure(row)),
      });
    }
    if (row.state === 'delivered' && op.state === 'committed') {
      await commitUsage(user.userId, id);
      try {
        return NextResponse.json({ pending: false, terminal: true, resultState: 'delivered',
          ...(await replayDelivered(user.userId, row, op.quote, op.adminExempt)) });
      } catch (error) {
        if (error instanceof InputError && error.code === 'RESULT_EXPIRED') {
          return NextResponse.json({
            pending: false, terminal: true, requestId: id, jobId: row.jobId,
            operationState: op.state, jobState: null, resultState: 'expired',
            code: error.code, error: error.message, account: op.account,
          }, { status: 410 });
        }
        throw error;
      }
    }
    if (['released', 'refunded', 'failed'].includes(row.state)) {
      return NextResponse.json({
        pending: false, terminal: true, requestId: id, jobId: row.jobId,
        operationState: op.state, jobState: row.state === 'failed' ? 'failed' : null,
        resultState: row.state, quote: op.quote, account: op.account,
        ...(await requestFailure(row, false)),
      });
    }
    let jobId = op.jobId || row.jobId;
    if (!jobId) {
      const recovered = await jobByKey(requestKey(user.userId, id));
      if (recovered) {
        jobId = recovered.job_id;
        await GenerationRequest.updateOne({ operationId: id, userId: user.userId },
          { $set: { jobId, state: 'accepted', updatedAt: new Date() } });
        await attachCreditReservationJob(id, jobId);
      } else {
        if (await isGenerationPaused() === true) {
          return NextResponse.json({ ...pausedGenerationResponse(), pending: true, terminal: false,
            requestId: id, jobId: null, operationState: op.state, resultState: row.state,
            quote: op.quote, account: op.account }, { headers: { 'Cache-Control': 'no-store' } });
        }
        return NextResponse.json({
          pending: true, terminal: false, needsRequestReplay: true,
          requestId: id, jobId: null, operationState: op.state,
          jobState: null, resultState: row.state, quote: op.quote, account: op.account,
        });
      }
    }
    const job = await jobById(jobId);
    if (job.state === 'failed' || job.state === 'cancelled') {
      await releaseFailedCreditReservation(id);
      await releaseSlot(user.userId, id);
      await GenerationRequest.updateOne({ operationId: id, userId: user.userId },
        { $set: { state: 'failed', prompt: null, failureCode: storedGenerationFailure(job.error, job.state.toUpperCase()), updatedAt: new Date() } });
      return NextResponse.json({
        pending: false, terminal: true, requestId: id, jobId,
        operationState: 'released', jobState: job.state, resultState: 'failed',
        ...generationFailureResponse(job.error),
        account: await getCreditAccount(user.userId),
      });
    }
    if (job.state === 'done' && job.result?.images?.length) {
      const selected = getGenerationProfile(row.profile, row.engine ?? 'flux2');
      const input: Prepared = {
        requestId: id, prompt: row.prompt, ratio: row.ratio, quality: row.quality,
        profile: row.profile, steps: row.steps, requestedSeed: row.requestedSeed, file: null,
        selected, resolvedSteps: row.steps, seed: row.resolvedSeed, reference: null,
        requestHash: row.requestHash, hasReferenceImage: row.hasReferenceImage,
      };
      return NextResponse.json({ pending: false, terminal: true, resultState: 'delivered',
        ...(await finish(user.userId, input, jobId, job.result, op.quote)) });
    }
    return NextResponse.json({
      pending: true, terminal: false, requestId: id, jobId,
      operationState: op.state, jobState: job.state, resultState: row.state,
      quote: op.quote, account: op.account,
    });
  } catch (error) {
    if (error instanceof PendingError) {
      return NextResponse.json({
        pending: true, terminal: false, requestId: id, jobId: error.jobId,
        jobState: 'unknown', resultState: 'unknown', code: 'GENERATION_PENDING',
        error: error.message,
      });
    }
    if (error instanceof TerminalError) {
      return NextResponse.json({ pending: false, terminal: true, requestId: id,
        resultState: 'failed', ...generationFailureResponse(error.message) });
    }
    console.error('[generate/status]', error);
    return NextResponse.json({ error: 'Status unavailable' }, { status: 500 });
  }
}
