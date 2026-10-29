import { createHash } from 'crypto';
import sharp from '@/lib/image-decoder';
import { connectDB } from '@/lib/mongodb';
import {
  attachCreditReservationJob,
  commitCreditReservation,
  getCreditReservationForUser,
  refundCreditReservation,
  releaseCreditReservation,
  releaseFailedCreditReservation,
} from '@/lib/credits-engine';
import { commitUsage, releaseSlot } from '@/lib/quota';
import CreditOperation from '@/models/CreditOperation';
import CreditWallet from '@/models/CreditWallet';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import GenerationRequest from '@/models/GenerationRequest';
import { persistOriginalDelivery } from '@/lib/original-delivery';
import { cleanupOriginals, originalStoreEnabled, OriginalCapacityError, readBoundedImage, readOriginal } from '@/lib/original-store';
import { storedGenerationFailure } from '@/lib/generation-failure';

const LB_URL = process.env.LB_URL || 'http://127.0.0.1:8000';
const LB_TOKEN = process.env.LB_SHARED_TOKEN || '';
const FETCH_TIMEOUT_MS = Math.max(1000, Math.min(30000, Number(process.env.GENERATION_RECOVERY_FETCH_TIMEOUT_MS || 10000)));
const NODE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const ACTIVE_STATES = ['prepared', 'reserved', 'dispatching', 'submitting', 'accepted', 'verifying', 'closing'] as const;

export type ImageLocation = { node: string; filename: string; subfolder: string; type: string };
type StoredRequest = {
  operationId: string;
  userId: unknown;
  state: string;
  jobId: string | null;
  promptHash: string;
  updatedAt: Date;
  dispatchFenceVersion?: number;
  failureCode?: string | null;
};
type Job = {
  job_id?: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  result?: { images?: string[] };
  error?: string;
};
export type GenerationRecoveryOutcome =
  | 'pending'
  | 'delivered'
  | 'failed'
  | 'refunded'
  | 'released'
  | 'unchanged';

export interface GenerationRecoveryResult {
  operationId: string;
  outcome: GenerationRecoveryOutcome;
  jobId: string | null;
  recoveredJob: boolean;
  reason?: string;
}

export interface GenerationRecoverySummary {
  inspected: number;
  delivered: number;
  failed: number;
  refunded: number;
  released: number;
  recovered: number;
  unchanged: number;
  uncertain: number;
  oldestUncertainAt: string | null;
  errors: number;
}

const headers = (): HeadersInit => LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {};
const keyFor = (userId: string, operationId: string) =>
  createHash('sha256').update(userId + '\0' + operationId).digest('hex');

function abortSignal() {
  return AbortSignal.timeout(FETCH_TIMEOUT_MS);
}

function parseLocation(value: string): ImageLocation | null {
  try {
    const url = new URL(value, 'http://lb');
    const node = url.searchParams.get('node') || '';
    const filename = url.searchParams.get('filename') || '';
    const subfolder = url.searchParams.get('subfolder') || '';
    const type = url.searchParams.get('type') || 'output';
    if (url.pathname !== '/api/image' || !NODE_ID.test(node) || !filename
      || /[\\/]/.test(filename) || filename.includes('..')
      || subfolder.includes('..') || subfolder.includes('\\')) return null;
    return { node, filename, subfolder, type };
  } catch {
    return null;
  }
}

async function readJob(jobId: string): Promise<Job | null> {
  try {
    const response = await fetch(LB_URL + '/jobs/' + encodeURIComponent(jobId), {
      headers: headers(),
      cache: 'no-store',
      signal: abortSignal(),
    });
    if (!response.ok) return null;
    return await response.json() as Job;
  } catch {
    return null;
  }
}

type JobLookup = { kind: 'found'; job: Job } | { kind: 'missing' } | { kind: 'unknown' };
async function recoverJob(userId: string, operationId: string): Promise<JobLookup> {
  try {
    const response = await fetch(LB_URL + '/jobs/by-request/' + keyFor(userId, operationId), {
      headers: headers(),
      cache: 'no-store',
      signal: abortSignal(),
    });
    if (response.status === 404) return { kind: 'missing' };
    if (!response.ok) return { kind: 'unknown' };
    return { kind: 'found', job: await response.json() as Job };
  } catch {
    return { kind: 'unknown' };
  }
}

async function validateImages(items: ImageLocation[], userId: string, operationId: string, jobId: string): Promise<Date | 'invalid' | 'unknown'> {
  if (!items.length) return 'invalid';
  const originals: Buffer[] = [];
  for (const item of items) {
    const stored = await readOriginal(jobId, originals.length);
    if (stored) { originals.push(stored); continue; }
    let response: Response;
    try {
      response = await fetch(LB_URL + '/image?' + new URLSearchParams(item), {
        headers: headers(),
        cache: 'no-store',
        signal: abortSignal(),
      });
    } catch {
      return 'unknown';
    }
    if (response.status >= 500) return 'unknown';
    if (!response.ok) return 'invalid';
    try {
      const bytes = await readBoundedImage(response);
      const meta = await sharp(bytes, { failOn: 'error', animated: false, limitInputPixels: 16777216 }).metadata();
      await sharp(bytes, { failOn: 'error', animated: false, limitInputPixels: 16777216 }).stats();
      if (!meta.width || !meta.height || meta.format !== 'png' || bytes.length < 64) return 'invalid';
      originals.push(bytes);
    } catch {
      return 'invalid';
    }
  }
  try { return await persistOriginalDelivery(userId, operationId, jobId, originals); }
  catch (error) {
    if (error instanceof OriginalCapacityError) return 'invalid';
    console.error('[generation-recovery/storage]', error);
    return 'unknown';
  }
}

let modelsReady: Promise<void> | null = null;
export async function initializeGenerationRecoveryModels(): Promise<void> {
  if (!modelsReady) {
    modelsReady = (async () => {
      await connectDB();
      await Promise.all([
        CreditOperation.init(),
        CreditWallet.init(),
        GenerationRequest.init(),
        GeneratedImageAccess.init(),
      ]);
    })().catch((error) => {
      modelsReady = null;
      throw error;
    });
  }
  return modelsReady;
}

export async function recoverGenerationRequest(
  operationId: string,
  expectedUserId?: string,
): Promise<GenerationRecoveryResult> {
  await initializeGenerationRecoveryModels();
  const filter: Record<string, unknown> = { operationId };
  if (expectedUserId) filter.userId = expectedUserId;
  const row = await GenerationRequest.findOne(filter).lean<StoredRequest>();
  if (!row) return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false, reason: 'not-found' };

  const userId = String(row.userId);
  const operation = await getCreditReservationForUser(operationId, userId);
  if (!operation) {
    const staleAdmission = row.state === 'reserved' && !row.jobId
      && new Date(row.updatedAt).getTime() <= Date.now() - 90_000;
    if (staleAdmission || (row.state === 'closing' && !row.jobId)) {
      const fenced = await GenerationRequest.updateOne(
        { operationId, userId, state: row.state, jobId: null },
        { $set: { state: 'closing', failureCode: row.failureCode || 'ADMISSION_NOT_STARTED', updatedAt: new Date() } },
      );
      if (fenced.modifiedCount === 1 || row.state === 'closing') {
        await releaseSlot(userId, operationId);
        return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false,
          reason: 'admission-closing' };
      }
    }
    return { operationId, outcome: 'unchanged', jobId: row.jobId, recoveredJob: false, reason: 'operation-not-found' };
  }

  if (operation.state === 'released' || operation.state === 'refunded') {
    await releaseSlot(userId, operationId);
    await GenerationRequest.updateOne(
      { operationId, userId, state: { $nin: ['released', 'refunded'] } },
      { $set: { state: operation.state, prompt: null, updatedAt: new Date() } },
    );
    return { operationId, outcome: operation.state, jobId: operation.jobId || row.jobId, recoveredJob: false };
  }

  if (row.state === 'closing' && operation.state === 'reserved' && !operation.jobId) {
    if (row.failureCode === 'DISPATCH_FENCED') {
      const lookup = await recoverJob(userId, operationId);
      if (lookup.kind === 'unknown') {
        return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false, reason: 'job-unavailable' };
      }
      if (lookup.kind === 'found' && lookup.job.job_id) {
        await attachCreditReservationJob(operationId, lookup.job.job_id);
        await GenerationRequest.updateOne(
          { operationId, userId, state: 'closing' },
          { $set: { jobId: lookup.job.job_id, state: 'accepted', failureCode: null, updatedAt: new Date() } },
        );
        return recoverGenerationRequest(operationId, userId);
      }
    }
    await releaseCreditReservation(operationId);
    await releaseSlot(userId, operationId);
    await GenerationRequest.updateOne(
      { operationId, userId, state: 'closing' },
      { $set: { state: 'released', prompt: null, failureCode: 'DISPATCH_NOT_STARTED', updatedAt: new Date() } },
    );
    return { operationId, outcome: 'released', jobId: null, recoveredJob: false };
  }

  const safelyPreDispatch = row.state === 'prepared' || row.state === 'reserved'
    || (row.state === 'dispatching' && row.dispatchFenceVersion === 1);
  if (safelyPreDispatch && operation.state === 'reserved' && !operation.jobId && !row.jobId
    && new Date(row.updatedAt).getTime() <= Date.now() - 90_000) {
    const fenced = await GenerationRequest.updateOne(
      { operationId, userId, state: row.state, updatedAt: { $lte: new Date(Date.now() - 90_000) } },
      { $set: { state: 'closing', failureCode: row.state === 'dispatching' ? 'DISPATCH_FENCED' : 'DISPATCH_NOT_STARTED', updatedAt: new Date() } },
    );
    if (fenced.modifiedCount === 1) {
      return recoverGenerationRequest(operationId, userId);
    }
    return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false, reason: 'dispatch-raced' };
  }
  if (operation.state === 'committed' && row.state === 'delivered') {
    await commitUsage(userId, operationId);
    await GenerationRequest.updateOne(
      { operationId, userId, usageFinalizedAt: null },
      { $set: { usageFinalizedAt: new Date(), updatedAt: new Date() } },
    );
    return { operationId, outcome: 'delivered', jobId: operation.jobId || row.jobId, recoveredJob: false };
  }

  const persistedJobId = operation.jobId || row.jobId;
  if (persistedJobId) {
    const access = await GeneratedImageAccess.findOne({ jobId: persistedJobId, userId }).lean<{ images: ImageLocation[] }>();
    if (access) {
      await commitCreditReservation(operationId);
      await GenerationRequest.updateOne(
        { operationId, userId },
        { $set: { state: 'delivered', prompt: null, images: access.images, deliveryVerifiedAt: new Date(), updatedAt: new Date() } },
      );
      await commitUsage(userId, operationId);
      await GenerationRequest.updateOne(
        { operationId, userId, usageFinalizedAt: null },
        { $set: { usageFinalizedAt: new Date(), updatedAt: new Date() } },
      );
      return { operationId, outcome: 'delivered', jobId: persistedJobId, recoveredJob: false };
    }
  }

  let jobId = operation.jobId || row.jobId;
  let recoveredJob = false;
  let job: Job | null = null;
  if (!jobId) {
    const lookup = await recoverJob(userId, operationId);
    if (lookup.kind !== 'found') {
      return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false,
        reason: lookup.kind === 'missing' ? 'job-missing' : 'job-unavailable' };
    }
    job = lookup.job;
    jobId = job.job_id || null;
    if (!jobId) {
      return { operationId, outcome: 'unchanged', jobId: null, recoveredJob: false, reason: 'job-unavailable' };
    }
    await attachCreditReservationJob(operationId, jobId);
    await GenerationRequest.updateOne(
      { operationId, userId },
      { $set: { jobId, state: 'accepted', updatedAt: new Date() } },
    );
    recoveredJob = true;
  }

  job ||= await readJob(jobId);
  if (!job) {
    return { operationId, outcome: 'unchanged', jobId, recoveredJob, reason: 'job-unavailable' };
  }
  if (job.state === 'queued' || job.state === 'running') {
    return { operationId, outcome: 'pending', jobId, recoveredJob };
  }
  if (job.state === 'failed' || job.state === 'cancelled') {
    if (operation.state !== 'committed') await releaseFailedCreditReservation(operationId);
    await releaseSlot(userId, operationId);
    await GenerationRequest.updateOne(
      { operationId, userId },
      { $set: { state: 'failed', prompt: null, failureCode: storedGenerationFailure(job.error, job.state.toUpperCase()), updatedAt: new Date() } },
    );
    return { operationId, outcome: 'failed', jobId, recoveredJob };
  }

  await GenerationRequest.updateOne(
    { operationId, userId, state: { $in: ACTIVE_STATES } },
    { $set: { state: 'verifying', updatedAt: new Date() } },
  );
  const images = (job.result?.images || []).slice(0, 16)
    .map(parseLocation).filter((item): item is ImageLocation => !!item);
  const health = await validateImages(images, userId, operationId, jobId);
  if (health === 'unknown') {
    return { operationId, outcome: 'unchanged', jobId, recoveredJob, reason: 'artifact-unavailable' };
  }
  if (health === 'invalid') {
    await commitCreditReservation(operationId);
    await refundCreditReservation(operationId);
    await releaseSlot(userId, operationId);
    await GenerationRequest.updateOne(
      { operationId, userId },
      { $set: { state: 'refunded', prompt: null, failureCode: 'ARTIFACT_INVALID', updatedAt: new Date() } },
    );
    return { operationId, outcome: 'refunded', jobId, recoveredJob };
  }

  const now = new Date();
  await GeneratedImageAccess.findOneAndUpdate(
    { jobId, userId },
    { $setOnInsert: {
      jobId,
      userId,
      promptHash: row.promptHash,
      images,
      deliveryVerifiedAt: now,
      expiresAt: health,
      originalStored: originalStoreEnabled(),
      createdAt: now,
    } },
    { upsert: true },
  );
  await commitCreditReservation(operationId);
  await GenerationRequest.updateOne(
    { operationId, userId },
    { $set: {
      state: 'delivered',
      prompt: null,
      images,
      deliveryVerifiedAt: now,
      updatedAt: now,
    } },
  );
  await commitUsage(userId, operationId);
  await GenerationRequest.updateOne(
    { operationId, userId, usageFinalizedAt: null },
    { $set: { usageFinalizedAt: new Date(), updatedAt: new Date() } },
  );
  return { operationId, outcome: 'delivered', jobId, recoveredJob };
}

export async function reconcilePendingGenerationRequests(
  limit = 25,
): Promise<GenerationRecoverySummary> {
  await initializeGenerationRecoveryModels();
  await cleanupOriginals().catch(error => console.error('[original-cleanup]', error));
  const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 25));
  const rows = await GenerationRequest.find({ $or: [
    { state: { $in: ACTIVE_STATES } },
    { state: 'delivered', usageFinalizedAt: null },
  ] })
    .sort({ recoveryCheckedAt: 1, updatedAt: 1 })
    .limit(boundedLimit)
    .select('operationId state updatedAt')
    .lean<Array<{ operationId: string; state: string; updatedAt: Date }>>();
  const summary: GenerationRecoverySummary = {
    inspected: 0,
    delivered: 0,
    failed: 0,
    refunded: 0,
    released: 0,
    recovered: 0,
    unchanged: 0,
    uncertain: 0,
    oldestUncertainAt: null,
    errors: 0,
  };
  for (const row of rows) {
    summary.inspected += 1;
    try {
      const result = await recoverGenerationRequest(row.operationId);
      if (result.recoveredJob) summary.recovered += 1;
      if (result.outcome === 'delivered') summary.delivered += 1;
      else if (result.outcome === 'failed') summary.failed += 1;
      else if (result.outcome === 'refunded') summary.refunded += 1;
      else if (result.outcome === 'released') summary.released += 1;
      else {
        summary.unchanged += 1;
        if ((row.state === 'submitting' || row.state === 'closing')
          && (result.reason === 'job-missing' || result.reason === 'job-unavailable')) {
          summary.uncertain += 1;
          const timestamp = new Date(row.updatedAt).toISOString();
          if (!summary.oldestUncertainAt || timestamp < summary.oldestUncertainAt) {
            summary.oldestUncertainAt = timestamp;
          }
        }
      }
    } catch (error) {
      summary.errors += 1;
      console.error('[generation-recovery]', row.operationId, error);
    } finally {
      await GenerationRequest.updateOne(
        { operationId: row.operationId },
        { $set: { recoveryCheckedAt: new Date() } },
      ).catch((error) => console.error('[generation-recovery/cursor]', row.operationId, error));
    }
  }
  return summary;
}
