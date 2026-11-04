import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import User from '../models/User';
import CreditOperation from '../models/CreditOperation';
import CreditWallet from '../models/CreditWallet';
import GeneratedImageAccess from '../models/GeneratedImageAccess';
import GenerationRequest from '../models/GenerationRequest';
import {
  attachCreditReservationJob,
  commitCreditReservation,
  getCreditAccount,
  getCreditReservationForUser,
  refundCreditReservation,
  reserveGenerationCredits,
} from './credits-engine';
import { quoteGenerationCredits } from './credits';
import { tryAcquireSlot } from './quota';

const TEST_DATABASE = 'fluction_credits_test_20260908';
const testUri = process.env.CREDITS_TEST_MONGODB_URI ?? '';

function databaseFromUri(uri: string): string {
  try {
    return new URL(uri).pathname.replace(/^\//, '').split('/')[0];
  } catch {
    return '';
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const jobId = (value: string) => createHash('md5').update(value).digest('hex');
const imageLocation = (filename: string) =>
  `/api/image?node=node_1&filename=${encodeURIComponent(filename)}&subfolder=&type=output`;

test('credits recovery worker closes crash gaps fairly on standalone Mongo without network', {
  skip: !testUri,
  timeout: 60_000,
}, async () => {
  assert.equal(databaseFromUri(testUri), TEST_DATABASE);
  process.env.MONGODB_URI = testUri;
  process.env.LB_URL = 'http://127.0.0.1:1';
  process.env.LB_SHARED_TOKEN = 'synthetic-test-token';
  await mongoose.connect(testUri);
  assert.equal(mongoose.connection.db?.databaseName, TEST_DATABASE);

  const suffix = randomUUID().replaceAll('-', '');
  const userIds: mongoose.Types.ObjectId[] = [];
  const originalFetch = globalThis.fetch;
  const jobs = new Map<string, Record<string, unknown>>();
  const byRequestStatus = new Map<string, number>();
  const images = new Map<string, Buffer>();
  const imageFetches = new Map<string, number>();

  globalThis.fetch = async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    assert.equal(url.origin, 'http://127.0.0.1:1', 'recovery test must never make a real HTTP request');
    if (url.pathname.startsWith('/jobs/by-request/')) {
      const key = decodeURIComponent(url.pathname.slice('/jobs/by-request/'.length));
      return new Response('{}', {
        status: byRequestStatus.get(key) ?? 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.pathname.startsWith('/jobs/')) {
      const id = decodeURIComponent(url.pathname.slice('/jobs/'.length));
      const value = jobs.get(id);
      return value
        ? new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/image') {
      const filename = url.searchParams.get('filename') ?? '';
      imageFetches.set(filename, (imageFetches.get(filename) ?? 0) + 1);
      const value = images.get(filename);
      return value
        ? new Response(new Uint8Array(value), { status: 200, headers: { 'content-type': 'image/png' } })
        : new Response('', { status: 404 });
    }
    throw new Error(`Unexpected recovery URL: ${url.pathname}`);
  };

  async function createUser(label: string) {
    const created = await User.create({
      username: `credits_recovery_${label}_${suffix}`,
      password: 'synthetic-not-a-real-password',
      role: 'user',
    });
    userIds.push(created._id);
    return String(created._id);
  }

  async function createRow(input: {
    userId: string;
    operationId: string;
    state: 'prepared' | 'reserved' | 'dispatching' | 'closing' | 'accepted' | 'delivered';
    jobId?: string | null;
    dispatchFenceVersion?: number;
    failureCode?: string | null;
    images?: Array<{ node: string; filename: string; subfolder: string; type: string }>;
    usageFinalizedAt?: Date | null;
    updatedAt?: Date;
  }) {
    return GenerationRequest.create({
      operationId: input.operationId,
      userId: input.userId,
      requestHash: digest(`request:${input.operationId}`),
      promptHash: digest(`prompt:${input.operationId}`),
      prompt: input.state === 'delivered' ? null : 'synthetic recovery prompt',
      profile: 'turbo',
      steps: 8,
      ratio: '1:1',
      quality: 'medium',
      requestedSeed: 1,
      resolvedSeed: 1,
      hasReferenceImage: false,
      state: input.state,
      jobId: input.jobId ?? null,
      dispatchFenceVersion: input.dispatchFenceVersion ?? 0,
      failureCode: input.failureCode ?? null,
      images: input.images ?? [],
      usageFinalizedAt: input.usageFinalizedAt ?? null,
      updatedAt: input.updatedAt ?? new Date(),
    });
  }

  const quote = quoteGenerationCredits({
    profile: 'turbo',
    steps: 8,
    quality: 'medium',
    hasReferenceImage: false,
    prompt: 'synthetic recovery prompt',
  });

  async function reserveAttached(label: string, state: 'prepared' | 'accepted' = 'accepted') {
    const userId = await createUser(label);
    const operationId = `test:recovery:${label}:${suffix}`;
    const attachedJobId = jobId(operationId);
    await getCreditAccount(userId);
    await reserveGenerationCredits({ userId, operationId, quote });
    await tryAcquireSlot(userId, 'user', operationId);
    await attachCreditReservationJob(operationId, attachedJobId);
    await createRow({ userId, operationId, state, jobId: attachedJobId });
    return { userId, operationId, attachedJobId };
  }

  try {
    const pixels = Buffer.alloc(32 * 32 * 3);
    for (let index = 0; index < pixels.length; index += 1) pixels[index] = (index * 31) % 251;
    const validPng = await sharp(pixels, { raw: { width: 32, height: 32, channels: 3 } }).png().toBuffer();
    const corruptPng = Buffer.from(validPng);
    const idat = corruptPng.indexOf(Buffer.from('IDAT'));
    assert.ok(idat > 0);
    corruptPng[idat + 9] ^= 0xff;
    const corruptMetadata = await sharp(corruptPng, { failOn: 'error', animated: false }).metadata();
    assert.equal(corruptMetadata.width, 32, 'corrupt fixture must still have a parseable PNG header');
    await assert.rejects(sharp(corruptPng, { failOn: 'error', animated: false }).stats());

    const {
      recoverGenerationRequest,
      reconcilePendingGenerationRequests,
    } = await import('./generation-recovery-server');

    const valid = await reserveAttached('valid');
    const validFilename = `valid_${suffix}.png`;
    images.set(validFilename, validPng);
    jobs.set(valid.attachedJobId, {
      job_id: valid.attachedJobId,
      state: 'done',
      result: { images: [imageLocation(validFilename)] },
    });
    const validResult = await recoverGenerationRequest(valid.operationId, valid.userId);
    assert.equal(validResult.outcome, 'delivered');
    assert.equal(imageFetches.get(validFilename), 1, 'valid artifact should be fetched and fully decoded once');
    assert.equal((await getCreditReservationForUser(valid.operationId, valid.userId))?.state, 'committed');
    assert.ok(await GeneratedImageAccess.exists({ jobId: valid.attachedJobId, userId: valid.userId }));
    const validUser = await User.findById(valid.userId).lean<{
      activeGenerationRequestIds: string[];
      dailyCount: number;
    }>();
    assert.deepEqual(validUser?.activeGenerationRequestIds, []);
    assert.equal(validUser?.dailyCount, 1);
    assert.equal(Object.hasOwn(validUser!, 'totalCount'), false);
    assert.ok((await GenerationRequest.findOne({ operationId: valid.operationId }).lean())?.usageFinalizedAt);

    const delivered = await reserveAttached('delivered-crash');
    const deliveredFilename = `delivered_${suffix}.png`;
    await commitCreditReservation(delivered.operationId);
    await GeneratedImageAccess.create({
      jobId: delivered.attachedJobId,
      userId: delivered.userId,
      promptHash: digest('delivered-crash'),
      images: [{ node: 'node_1', filename: deliveredFilename, subfolder: '', type: 'output' }],
      deliveryVerifiedAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await GenerationRequest.updateOne(
      { operationId: delivered.operationId },
      { $set: {
        state: 'delivered',
        prompt: null,
        images: [{ node: 'node_1', filename: deliveredFilename, subfolder: '', type: 'output' }],
        usageFinalizedAt: null,
      } },
    );
    assert.equal((await recoverGenerationRequest(delivered.operationId, delivered.userId)).outcome, 'delivered');
    assert.equal((await recoverGenerationRequest(delivered.operationId, delivered.userId)).outcome, 'delivered');
    const deliveredUser = await User.findById(delivered.userId).lean<{
      activeGenerationRequestIds: string[];
      dailyCount: number;
    }>();
    assert.deepEqual(deliveredUser?.activeGenerationRequestIds, []);
    assert.equal(deliveredUser?.dailyCount, 1, 'usage finalization must be exact-once');
    assert.equal(Object.hasOwn(deliveredUser!, 'totalCount'), false);

    const refunded = await reserveAttached('refunded-precedence');
    await commitCreditReservation(refunded.operationId);
    await refundCreditReservation(refunded.operationId);
    jobs.set(refunded.attachedJobId, {
      job_id: refunded.attachedJobId,
      state: 'done',
      result: { images: [imageLocation(`must_not_fetch_${suffix}.png`)] },
    });
    assert.equal((await recoverGenerationRequest(refunded.operationId, refunded.userId)).outcome, 'refunded');
    assert.equal(await GeneratedImageAccess.exists({ jobId: refunded.attachedJobId }), null);
    assert.equal((await GenerationRequest.findOne({ operationId: refunded.operationId }).lean())?.state, 'refunded');
    assert.deepEqual(
      (await User.findById(refunded.userId).lean<{ activeGenerationRequestIds: string[] }>())?.activeGenerationRequestIds,
      [],
    );

    const prepared = await reserveAttached('prepared-row', 'prepared');
    const preparedFilename = `prepared_${suffix}.png`;
    images.set(preparedFilename, validPng);
    jobs.set(prepared.attachedJobId, {
      job_id: prepared.attachedJobId,
      state: 'done',
      result: { images: [imageLocation(preparedFilename)] },
    });
    const preparedSummary = await reconcilePendingGenerationRequests(100);
    assert.ok(preparedSummary.inspected >= 1);
    assert.equal((await GenerationRequest.findOne({ operationId: prepared.operationId }).lean())?.state, 'delivered');

    async function createStaleDispatch(label: string, lookupStatus: number) {
      const userId = await createUser(label);
      const operationId = `test:recovery:${label}:${suffix}`;
      await getCreditAccount(userId);
      await reserveGenerationCredits({ userId, operationId, quote });
      await tryAcquireSlot(userId, 'user', operationId);
      byRequestStatus.set(digest(userId + '\0' + operationId), lookupStatus);
      await createRow({
        userId,
        operationId,
        state: 'dispatching',
        dispatchFenceVersion: 1,
        updatedAt: new Date(Date.now() - 120_000),
      });
      return { userId, operationId };
    }

    const explicitlyMissing = await createStaleDispatch('dispatch-missing', 404);
    assert.equal(
      (await recoverGenerationRequest(explicitlyMissing.operationId, explicitlyMissing.userId)).outcome,
      'released',
      'a stale fenced dispatch may release only after the LB explicitly proves the request key is missing',
    );
    assert.equal(
      (await getCreditReservationForUser(explicitlyMissing.operationId, explicitlyMissing.userId))?.state,
      'released',
    );
    assert.deepEqual(
      (await User.findById(explicitlyMissing.userId).lean<{ activeGenerationRequestIds: string[] }>())?.activeGenerationRequestIds,
      [],
    );
    assert.equal((await getCreditAccount(explicitlyMissing.userId)).balances.available, 1_000);

    const lookupUnknown = await createStaleDispatch('dispatch-unknown', 503);
    const unknownResult = await recoverGenerationRequest(lookupUnknown.operationId, lookupUnknown.userId);
    assert.equal(unknownResult.outcome, 'unchanged');
    assert.equal(unknownResult.reason, 'job-unavailable');
    assert.equal(
      (await GenerationRequest.findOne({ operationId: lookupUnknown.operationId }).lean())?.state,
      'closing',
      'unknown LB state must retain the durable closing fence for later recovery',
    );
    assert.equal(
      (await getCreditReservationForUser(lookupUnknown.operationId, lookupUnknown.userId))?.state,
      'reserved',
      'unknown LB state must never refund the reservation',
    );
    assert.deepEqual(
      (await User.findById(lookupUnknown.userId).lean<{ activeGenerationRequestIds: string[] }>())?.activeGenerationRequestIds,
      [lookupUnknown.operationId],
      'unknown LB state must retain the active slot',
    );
    assert.equal((await getCreditAccount(lookupUnknown.userId)).balances.available, 900);

    const missingA = await reserveAttached('missing-a');
    const missingB = await reserveAttached('missing-b');
    const fair = await reserveAttached('fair-later');
    const fairFilename = `fair_${suffix}.png`;
    images.set(fairFilename, validPng);
    jobs.set(fair.attachedJobId, {
      job_id: fair.attachedJobId,
      state: 'done',
      result: { images: [imageLocation(fairFilename)] },
    });
    const old = new Date(Date.now() - 60_000);
    await GenerationRequest.updateMany(
      { operationId: { $in: [missingA.operationId, missingB.operationId] } },
      { $set: { updatedAt: old, recoveryCheckedAt: null } },
    );
    await GenerationRequest.updateOne(
      { operationId: fair.operationId },
      { $set: { updatedAt: new Date(), recoveryCheckedAt: null } },
    );
    await reconcilePendingGenerationRequests(2);
    await reconcilePendingGenerationRequests(2);
    assert.equal(
      (await GenerationRequest.findOne({ operationId: fair.operationId }).lean())?.state,
      'delivered',
      'old missing jobs must not starve a later recoverable request',
    );

    const corrupt = await reserveAttached('corrupt');
    const corruptFilename = `corrupt_${suffix}.png`;
    images.set(corruptFilename, corruptPng);
    jobs.set(corrupt.attachedJobId, {
      job_id: corrupt.attachedJobId,
      state: 'done',
      result: { images: [imageLocation(corruptFilename)] },
    });
    assert.equal((await recoverGenerationRequest(corrupt.operationId, corrupt.userId)).outcome, 'refunded');
    assert.equal((await getCreditReservationForUser(corrupt.operationId, corrupt.userId))?.state, 'refunded');
    assert.equal((await GenerationRequest.findOne({ operationId: corrupt.operationId }).lean())?.state, 'refunded');
    assert.equal((await getCreditAccount(corrupt.userId)).balances.available, 1_000);
  } finally {
    globalThis.fetch = originalFetch;
    await GeneratedImageAccess.deleteMany({ userId: { $in: userIds } });
    await GenerationRequest.deleteMany({ userId: { $in: userIds } });
    await CreditOperation.deleteMany({ userId: { $in: userIds } });
    await CreditWallet.deleteMany({ userId: { $in: userIds } });
    await User.deleteMany({ _id: { $in: userIds }, username: { $regex: suffix } });
    await mongoose.disconnect();
    delete process.env.MONGODB_URI;
    delete process.env.LB_URL;
    delete process.env.LB_SHARED_TOKEN;
  }
});
