import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { after, before, beforeEach } from 'node:test';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { signToken } from '@/lib/crypto/jwt';
import * as moderation from '@/lib/moderation';
import * as credits from '@/lib/credits';
import * as engine from '@/lib/credits-engine';
import * as quota from '@/lib/quota';
import User from '@/models/User';
import CreditWallet from '@/models/CreditWallet';
import CreditOperation from '@/models/CreditOperation';
import GenerationRequest from '@/models/GenerationRequest';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import OriginalGeneration from '@/models/OriginalGeneration';
import ModerationPolicy from '@/models/ModerationPolicy';
import * as generateRoute from '@/app/api/generate/route';
import * as imageRoute from '@/app/api/image/route';
import * as activeRoute from '@/app/api/generate/active/route';

const uri = process.env.CREDITS_TEST_MONGODB_URI;
if (!uri || !uri.endsWith('/fluction_credits_test_20260908')) {
  throw new Error('CREDITS_TEST_MONGODB_URI must target the approved isolated test database');
}
if (process.env.MONGODB_URI !== uri || process.env.LB_URL !== 'http://127.0.0.1:1') {
  throw new Error('MONGODB_URI and LB_URL must target the approved isolated fixtures');
}
const originalFetch = globalThis.fetch;
const prefix = 'generate-route-test-';
const operationPrefix = '10000000-0000-4000-8000-';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWNgZGL+D8IMMAYAHtAEFYRc9U8AAAAASUVORK5CYII=',
  'base64',
);
let fetchHandler: (url: string, init?: RequestInit) => Promise<Response>;

globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  assert.ok(url.startsWith('http://127.0.0.1:1/'), 'external HTTP is forbidden in route integration tests: ' + url);
  if (new URL(url).pathname === '/moderate') return Response.json({ severity: 'safe', decision: 'allow', categories: [] });
  return fetchHandler(url, init);
};

async function createUser(suffix: string) {
  const user = await User.create({ username: prefix + suffix, password: 'test-only', role: 'user' });
  return { user, token: await signToken({ userId: String(user._id), username: user.username, sessionVersion: user.sessionVersion ?? 0 }) };
}

function jsonRequest(token: string, body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'session=' + token },
    body: JSON.stringify(body),
  });
}

function baseBody(requestId: string, prompt = 'safe route integration prompt') {
  return { requestId, prompt, ratio: '1:1', quality: 'low', profile: 'turbo', steps: 8, seed: 7 };
}

function successfulJob(jobId: string, empty = false) {
  let submitted = false;
  fetchHandler = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/jobs/by-request/')) {
      return submitted
        ? Response.json({ job_id: jobId, state: 'done', result: { images: empty ? [] : [
          'http://lb/api/image?node=node-a&filename=result.png&subfolder=&type=output',
        ] } })
        : new Response(null, { status: 404 });
    }
    if (parsed.pathname === '/jobs' && init?.method === 'POST') {
      submitted = true;
      return Response.json({ job_id: jobId }, { status: 202 });
    }
    if (parsed.pathname === '/jobs/' + jobId) {
      return Response.json({ job_id: jobId, state: 'done', result: { images: empty ? [] : [
        'http://lb/api/image?node=node-a&filename=result.png&subfolder=&type=output',
      ] } });
    }
    if (parsed.pathname === '/image') {
      return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    throw new Error('unexpected mocked LB request: ' + parsed.pathname);
  };
}

before(async () => {
  await mongoose.connect(uri);
  await ModerationPolicy.findOneAndUpdate(
    { key: 'default' },
    { $set: {
      enabled: true,
      sexualBlockThreshold: 15,
      modelEnabled: true,
      modelReviewThreshold: 100,
      adminBypass: false,
      terms: [{ term: 'blockedtest', weight: 15, category: 'sexual', enabled: true }],
    } },
    { upsert: true },
  );
  moderation.invalidateModerationPolicyCache();
});

beforeEach(() => {
  moderation.invalidateModerationPolicyCache();
  fetchHandler = async (url) => { throw new Error('unexpected mocked LB request: ' + url); };
});

after(async () => {
  globalThis.fetch = originalFetch;
  const users = await User.find({ username: { $regex: '^' + prefix } }).select('_id').lean();
  const userIds = users.map((user) => user._id);
  await Promise.all([
    GeneratedImageAccess.deleteMany({ userId: { $in: userIds } }),
    OriginalGeneration.deleteMany({ userId: { $in: userIds } }),
    GenerationRequest.deleteMany({ userId: { $in: userIds } }),
    CreditOperation.deleteMany({ userId: { $in: userIds } }),
    CreditWallet.deleteMany({ userId: { $in: userIds } }),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);
  await mongoose.disconnect();
});

test('actual POST replays the same intent and rejects changed profile for the same requestId', async () => {
  const { token } = await createUser('replay');
  const requestId = operationPrefix + '000000000101';
  successfulJob('11111111111111111111111111111111');
  const first = await generateRoute.POST(jsonRequest(token, baseBody(requestId)));
  assert.equal(first.status, 200);
  if (process.env.ORIGINAL_STORAGE_DIR) {
    const original = await OriginalGeneration.findOne({ requestId }).lean<{ expiresAt: Date; thumbnail: string }>();
    assert.ok(original);
    assert.ok(original.thumbnail.startsWith('data:image/webp;base64,'));
    assert.ok(original.expiresAt.getTime() > Date.now() + 6 * 86400_000);
    const access = await GeneratedImageAccess.findOne({ jobId: '11111111111111111111111111111111' }).lean<{ originalStored: boolean }>();
    assert.equal(access?.originalStored, true);
  }
  const replay = await generateRoute.POST(jsonRequest(token, baseBody(requestId)));
  assert.equal(replay.status, 200);
  const conflict = await generateRoute.POST(jsonRequest(token, {
    ...baseBody(requestId),
    profile: 'base-dev',
    steps: 28,
  }));
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).code, 'REQUEST_ID_CONFLICT');
});

test('actual POST moderation fence releases a pre-existing reservation and slot once', async () => {
  const { user, token } = await createUser('moderation');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000102';
  const body = baseBody(requestId, 'blockedtest');
  const requestHash = createHash('sha256').update(JSON.stringify({
    prompt: body.prompt,
    ratio: body.ratio,
    quality: body.quality,
    profile: body.profile,
    steps: body.steps,
    requestedSeed: body.seed,
    referenceHash: null,
  })).digest('hex');
  const quote = credits.quoteGenerationCredits({
    profile: 'turbo',
    steps: 8,
    quality: 'low',
    hasReferenceImage: false,
    prompt: body.prompt,
  });
  await GenerationRequest.create({
    operationId: requestId,
    userId,
    requestHash,
    promptHash: createHash('sha256').update(body.prompt).digest('hex'),
    prompt: body.prompt,
    profile: 'turbo',
    steps: 8,
    ratio: '1:1',
    quality: 'low',
    requestedSeed: 7,
    resolvedSeed: 7,
    hasReferenceImage: false,
    state: 'prepared',
  });
  await engine.reserveGenerationCredits({ userId, operationId: requestId, quote });
  assert.equal((await quota.tryAcquireSlot(userId, 'user', requestId)).ok, true);

  const response = await generateRoute.POST(jsonRequest(token, body));
  assert.equal(response.status, 400);
  const operation = await engine.getCreditReservationForUser(requestId, userId);
  const saved = await User.findById(userId).lean<{ activeGenerationRequestIds: string[] }>();
  assert.equal(operation?.state, 'released');
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
  assert.equal(operation?.account.balances.available, 1000);
});

test('actual POST releases credits and slot when reference upload fails before any LB job POST', async () => {
  const { user, token } = await createUser('asset-fail');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000103';
  fetchHandler = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/jobs/by-request/')) return new Response(null, { status: 404 });
    if (parsed.pathname === '/assets') throw new TypeError('test upload network failure');
    throw new Error('LB job POST must not be reached');
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(baseBody(requestId))) form.set(key, String(value));
  form.set('referenceImage', new File([png], 'reference.png', { type: 'image/png' }));
  const response = await generateRoute.POST(new NextRequest('http://localhost/api/generate', {
    method: 'POST',
    headers: { Cookie: 'session=' + token },
    body: form,
  }));
  assert.equal(response.status, 502);
  const operation = await engine.getCreditReservationForUser(requestId, userId);
  const saved = await User.findById(userId).lean<{ activeGenerationRequestIds: string[] }>();
  assert.equal(operation?.state, 'released');
  assert.equal(operation?.account.balances.available, 1000);
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
});

test('actual POST commits then refunds a done job with no deliverable images', async () => {
  const { user, token } = await createUser('empty');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000104';
  successfulJob('44444444444444444444444444444444', true);
  const response = await generateRoute.POST(jsonRequest(token, baseBody(requestId)));
  assert.equal(response.status, 502);
  const operation = await engine.getCreditReservationForUser(requestId, userId);
  const saved = await User.findById(userId).lean<{ activeGenerationRequestIds: string[] }>();
  assert.equal(operation?.state, 'refunded');
  assert.equal(operation?.account.balances.available, 1000);
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
});

test('moderation closing fence cannot cancel another POST after it owns admission', async () => {
  const { user, token } = await createUser('admission-fence');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000106';
  const body = baseBody(requestId);
  const requestHash = createHash('sha256').update(JSON.stringify({
    prompt: body.prompt,
    ratio: body.ratio,
    quality: body.quality,
    profile: body.profile,
    steps: body.steps,
    requestedSeed: body.seed,
    referenceHash: null,
  })).digest('hex');
  await GenerationRequest.create({
    operationId: requestId,
    userId,
    requestHash,
    promptHash: createHash('sha256').update(body.prompt).digest('hex'),
    prompt: body.prompt,
    profile: 'turbo',
    steps: 8,
    ratio: '1:1',
    quality: 'low',
    requestedSeed: 7,
    resolvedSeed: 7,
    hasReferenceImage: false,
    state: 'prepared',
  });

  const jobId = '66666666666666666666666666666666';
  let unblockLookup!: () => void;
  let signalLookup!: () => void;
  const lookupReached = new Promise<void>((resolve) => { signalLookup = resolve; });
  const lookupBlocked = new Promise<void>((resolve) => { unblockLookup = resolve; });
  fetchHandler = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/jobs/by-request/')) {
      signalLookup();
      await lookupBlocked;
      return new Response(null, { status: 404 });
    }
    if (parsed.pathname === '/jobs' && init?.method === 'POST') {
      return Response.json({ job_id: jobId }, { status: 202 });
    }
    if (parsed.pathname === '/jobs/' + jobId) {
      return Response.json({ job_id: jobId, state: 'done', result: { images: [
        'http://lb/api/image?node=node-a&filename=admission.png&subfolder=&type=output',
      ] } });
    }
    if (parsed.pathname === '/image') {
      return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    throw new Error('unexpected mocked LB request: ' + parsed.pathname);
  };

  const post = generateRoute.POST(jsonRequest(token, body));
  await Promise.race([
    lookupReached,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('POST did not reach admission-owned dispatch')), 5000)),
  ]);
  const blocker = await GenerationRequest.updateOne(
    { operationId: requestId, userId, state: 'prepared', jobId: null },
    { $set: { state: 'closing', failureCode: 'MODERATION_BLOCKED', updatedAt: new Date() } },
  );
  assert.equal(blocker.modifiedCount, 0);
  const duringDispatch = await engine.getCreditReservationForUser(requestId, userId);
  assert.equal(duringDispatch?.state, 'reserved');
  unblockLookup();

  const response = await post;
  assert.equal(response.status, 200);
  const operation = await engine.getCreditReservationForUser(requestId, userId);
  const row = await GenerationRequest.findOne({ operationId: requestId }).lean<{ state: string }>();
  assert.equal(operation?.state, 'committed');
  assert.equal(row?.state, 'delivered');
});

test('GET keeps a stale no-operation admission fenced and pending without holding a slot', async () => {
  const { user, token } = await createUser('admission-gap');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000107';
  const body = baseBody(requestId);
  const requestHash = createHash('sha256').update(JSON.stringify({
    prompt: body.prompt,
    ratio: body.ratio,
    quality: body.quality,
    profile: body.profile,
    steps: body.steps,
    requestedSeed: body.seed,
    referenceHash: null,
  })).digest('hex');
  await GenerationRequest.create({
    operationId: requestId,
    userId,
    requestHash,
    promptHash: createHash('sha256').update(body.prompt).digest('hex'),
    prompt: body.prompt,
    profile: 'turbo',
    steps: 8,
    ratio: '1:1',
    quality: 'low',
    requestedSeed: 7,
    resolvedSeed: 7,
    hasReferenceImage: false,
    state: 'reserved',
  });
  assert.equal((await quota.tryAcquireSlot(userId, 'user', requestId)).ok, true);

  const fresh = await generateRoute.GET(new NextRequest(
    'http://localhost/api/generate?requestId=' + requestId,
    { headers: { Cookie: 'session=' + token } },
  ));
  assert.equal(fresh.status, 200);
  assert.deepEqual(await fresh.json(), {
    pending: true,
    terminal: false,
    requestId,
    jobId: null,
    operationState: null,
    jobState: null,
    resultState: 'reserved',
    code: 'GENERATION_PENDING',
  });

  await GenerationRequest.updateOne(
    { operationId: requestId },
    { $set: { updatedAt: new Date(Date.now() - 91_000) } },
  );
  const stale = await generateRoute.GET(new NextRequest(
    'http://localhost/api/generate?requestId=' + requestId,
    { headers: { Cookie: 'session=' + token } },
  ));
  assert.equal(stale.status, 200);
  const closed = await stale.json();
  assert.equal(closed.pending, true);
  assert.equal(closed.terminal, false);
  assert.equal(closed.resultState, 'closing');
  assert.equal(closed.operationState, null);
  const saved = await User.findById(userId).lean<{ activeGenerationRequestIds: string[] }>();
  assert.deepEqual(saved?.activeGenerationRequestIds, []);

  const quote = credits.quoteGenerationCredits({
    profile: 'turbo', steps: 8, quality: 'low', hasReferenceImage: false, prompt: body.prompt,
  });
  const lateReservation = await engine.reserveGenerationCredits({ userId, operationId: requestId, quote });
  assert.equal(lateReservation.state, 'reserved');
  assert.equal(lateReservation.account.balances.available, 900);
  const recovered = await generateRoute.GET(new NextRequest(
    'http://localhost/api/generate?requestId=' + requestId,
    { headers: { Cookie: 'session=' + token } },
  ));
  assert.equal(recovered.status, 200);
  const terminal = await recovered.json();
  assert.equal(terminal.pending, false);
  assert.equal(terminal.terminal, true);
  assert.equal(terminal.resultState, 'released');
  assert.equal(terminal.operationState, 'released');
  assert.equal(terminal.account.balances.available, 1000);
});

test('concurrent actual POST calls produce one LB submission and one usage completion', async () => {
  const { user, token } = await createUser('concurrent');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000105';
  const jobId = '55555555555555555555555555555555';
  let submitted = false;
  let jobPosts = 0;
  fetchHandler = async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/jobs/by-request/')) {
      return submitted
        ? Response.json({ job_id: jobId, state: 'done', result: { images: [
          'http://lb/api/image?node=node-a&filename=concurrent.png&subfolder=&type=output',
        ] } })
        : new Response(null, { status: 404 });
    }
    if (parsed.pathname === '/jobs' && init?.method === 'POST') {
      jobPosts += 1;
      submitted = true;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return Response.json({ job_id: jobId }, { status: 202 });
    }
    if (parsed.pathname === '/jobs/' + jobId) {
      return Response.json({ job_id: jobId, state: 'done', result: { images: [
        'http://lb/api/image?node=node-a&filename=concurrent.png&subfolder=&type=output',
      ] } });
    }
    if (parsed.pathname === '/image') {
      return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    throw new Error('unexpected mocked LB request: ' + parsed.pathname);
  };

  const [first, second] = await Promise.all([
    generateRoute.POST(jsonRequest(token, baseBody(requestId))),
    generateRoute.POST(jsonRequest(token, baseBody(requestId))),
  ]);
  assert.equal(jobPosts, 1);
  assert.ok([200, 202].includes(first.status));
  assert.ok([200, 202].includes(second.status));
  const operation = await engine.getCreditReservationForUser(requestId, userId);
  const saved = await User.findById(userId).lean<{
    activeGenerationRequestIds: string[]; totalCount: number;
  }>();
  assert.equal(operation?.state, 'committed');
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
  assert.equal(saved?.totalCount, 1);
});

test('async admission survives a closed browser: server recovery stores PRO originals and enforces ownership', async () => {
  const { user, token } = await createUser('async-pro');
  const other = await createUser('other-owner');
  const userId = String(user._id);
  const requestId = operationPrefix + '000000000108';
  const jobId = '8'.repeat(32);
  await engine.changeCreditMembership({ userId, operationId: operationPrefix + '000000000206', action: 'activate' });
  successfulJob(jobId);
  const request = jsonRequest(token, baseBody(requestId));
  request.headers.set('Prefer', 'respond-async');
  const admitted = await generateRoute.POST(request);
  assert.equal(admitted.status, 202);
  assert.equal((await engine.getCreditReservationForUser(requestId,userId))?.state, 'reserved');
  const unscoped = await activeRoute.GET(new NextRequest('http://localhost/api/generate/active', {headers:{Cookie:'session='+token}}));
  assert.equal((await unscoped.json()).request,null);
  const discovered = await activeRoute.GET(new NextRequest('http://localhost/api/generate/active?requestId='+requestId, {headers:{Cookie:'session='+token}}));
  assert.equal((await discovered.json()).request.requestId, requestId);
  const otherOwner = await activeRoute.GET(new NextRequest('http://localhost/api/generate/active?requestId='+requestId, {headers:{Cookie:'session='+other.token}}));
  assert.equal((await otherOwner.json()).request,null);
  const { recoverGenerationRequest } = await import('@/lib/generation-recovery-server');
  assert.equal((await recoverGenerationRequest(requestId,userId)).outcome, 'delivered');
  assert.equal((await engine.getCreditReservationForUser(requestId,userId))?.state, 'committed');
  const original = await OriginalGeneration.findOne({requestId}).lean<{expiresAt:Date}>();
  assert.ok(original && original.expiresAt.getTime() > Date.now() + 29 * 86400_000);
  // GPU output can disappear; the owned download must still be available locally.
  fetchHandler = async () => { throw new Error('GPU must not be contacted for stored originals'); };
  const url = 'http://localhost/api/image?job='+jobId+'&image=0&download=1';
  const denied = await imageRoute.GET(new NextRequest(url,{headers:{Cookie:'session='+other.token}}));
  assert.equal(denied.status,404);
  const download = await imageRoute.GET(new NextRequest(url,{headers:{Cookie:'session='+token}}));
  assert.equal(download.status,200);
  assert.match(download.headers.get('content-disposition') || '', /attachment/);
  assert.ok((await download.arrayBuffer()).byteLength > 0);
  const firstDownload = await imageRoute.GET(new NextRequest(url,{headers:{Cookie:'session='+token}}));
  const secondDownload = await imageRoute.GET(new NextRequest(url,{headers:{Cookie:'session='+token}}));
  assert.ok(Buffer.from(await firstDownload.arrayBuffer()).equals(Buffer.from(await secondDownload.arrayBuffer())));
  const replay = await recoverGenerationRequest(requestId,userId);
  assert.ok(['delivered','unchanged'].includes(replay.outcome));
  assert.equal(await OriginalGeneration.countDocuments({requestId}),1);
});

test('storage capacity rejects before reserving credits or submitting a GPU job', async () => {
  const {user,token}=await createUser('capacity');
  const requestId=operationPrefix+'000000000109';
  const old=process.env.ORIGINAL_STORAGE_MAX_BYTES;
  process.env.ORIGINAL_STORAGE_MAX_BYTES='1';
  try {
    const result=await generateRoute.POST(jsonRequest(token,baseBody(requestId)));
    assert.equal(result.status,503);
    assert.equal((await result.json()).code,'STORAGE_FULL');
    assert.equal(await engine.getCreditReservationForUser(requestId,String(user._id)),null);
    assert.equal((await engine.getCreditAccount(String(user._id))).balances.available,1000);
  } finally { if(old===undefined) delete process.env.ORIGINAL_STORAGE_MAX_BYTES; else process.env.ORIGINAL_STORAGE_MAX_BYTES=old; }
});
