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
import * as captionRoute from '@/app/api/internal/prompt-moderation/route';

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
let modelReviewCalls = 0;
let modelReviewBlocked = false;
let pausedFixture = false;

globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  assert.ok(url.startsWith('http://127.0.0.1:1/'), 'external HTTP is forbidden in route integration tests: ' + url);
  if (new URL(url).pathname === '/status') return Response.json({ ai_paused: pausedFixture, queue_length: 0, estimated_wait_seconds: 0 });
  if (new URL(url).pathname === '/moderate') {
    modelReviewCalls += 1;
    return Response.json(modelReviewBlocked
      ? { severity: 'unsafe', decision: 'block', categories: ['test-only'] }
      : { severity: 'safe', decision: 'allow', categories: [] });
  }
  return fetchHandler(url, init);
};

async function createUser(suffix: string, role: 'user' | 'pro' | 'admin' = 'user') {
  const user = await User.create({ username: prefix + suffix, password: 'test-only', role });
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

beforeEach(async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux2';
  await ModerationPolicy.updateOne({ key: 'default' }, { $set: { adminBypass: false } });
  moderation.invalidateModerationPolicyCache();
  modelReviewCalls = 0;
  modelReviewBlocked = false;
  pausedFixture = false;
  fetchHandler = async (url) => { throw new Error('unexpected mocked LB request: ' + url); };
});

test('FLUX3 generation keeps idempotency and old-engine replay after rollback', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  const { token } = await createUser('flux3-replay');
  const requestId = operationPrefix + '000000000901';
  const jobId = '90100000000000000000000000000001';
  successfulJob(jobId);
  const handler = fetchHandler;
  let capturedSteps: number | undefined;
  fetchHandler = async (url, init) => {
    if (new URL(url).pathname === '/jobs' && init?.method === 'POST') {
      const submitted = JSON.parse(String(init.body)) as { prompt: { __fluction_flux3__: { steps: number } } };
      capturedSteps = submitted.prompt.__fluction_flux3__.steps;
    }
    return handler(url, init);
  };
  const body = { ...baseBody(requestId), steps: 16 };
  const first = await generateRoute.POST(jsonRequest(token, body));
  assert.equal(first.status, 200, JSON.stringify(await first.clone().json()));
  assert.equal(capturedSteps, 16);
  const operation = await CreditOperation.findOne({ operationId: requestId }).lean<{ quote: { totalCredits: number } }>();
  assert.ok(operation);
  assert.equal(operation.quote.totalCredits, 100);
  const row = await GenerationRequest.findOne({ operationId: requestId }).lean<{ engine: string }>();
  assert.equal(row?.engine, 'flux3');
  process.env.FLUCTION_GENERATION_ENGINE = 'flux2';
  assert.equal((await generateRoute.POST(jsonRequest(token, body))).status, 200);
  assert.equal(await CreditOperation.countDocuments({ operationId: requestId }), 1);
});

test('FLUX3 edit uses a normalized asset, charges 130 and refunds technical failure', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  const { user, token } = await createUser('flux3-edit');
  const requestId = operationPrefix + '000000000902';
  const jobId = '90200000000000000000000000000001';
  successfulJob(jobId);
  const handler = fetchHandler;
  fetchHandler = async (url, init) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/assets') return Response.json({ asset_id: 'a'.repeat(32) }, { status: 201 });
    if (pathname === '/jobs' && init?.method === 'POST') {
      const submitted = JSON.parse(String(init.body));
      assert.equal(submitted.prompt.__fluction_flux3__.reference, '__FLUCTION_ASSET_0__');
      assert.deepEqual(submitted.assets, ['a'.repeat(32)]);
    }
    if (pathname === '/jobs/' + jobId) return Response.json({ job_id: jobId, state: 'failed', error: 'test-only failure' });
    return handler(url, init);
  };
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...baseBody(requestId), steps: 16 })) form.set(key, String(value));
  form.set('referenceImage', new File([png], 'test.png', { type: 'image/png' }));
  const response = await generateRoute.POST(new NextRequest('http://localhost/api/generate', {
    method: 'POST', headers: { Cookie: 'session=' + token }, body: form,
  }));
  assert.equal(response.status, 502, JSON.stringify(await response.clone().json()));
  const op = await CreditOperation.findOne({ operationId: requestId }).lean<{ state: string; quote: { totalCredits: number } }>();
  assert.ok(op);
  assert.equal(op.quote.totalCredits, 130);
  assert.ok(['released', 'refunded'].includes(op.state));
  assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
});

test('expanded-caption review is authenticated, scoped and fail-closed', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  process.env.GENERATION_PIPELINE_TOKEN = 't'.repeat(64);
  const { user, token } = await createUser('flux3-review');
  const requestId = operationPrefix + '000000000903';
  const jobId = '90300000000000000000000000000001';
  successfulJob(jobId);
  const submitted = await generateRoute.POST(new NextRequest('http://localhost/api/generate', {
    method: 'POST', headers: { Cookie: 'session=' + token, 'Content-Type': 'application/json', Prefer: 'respond-async' },
    body: JSON.stringify({ ...baseBody(requestId), steps: 16 }),
  }));
  assert.equal(submitted.status, 202);
  function review(prompt: string, auth = true, job = jobId) {
    return captionRoute.POST(new NextRequest('http://localhost/api/internal/prompt-moderation', {
      method: 'POST', headers: { 'Content-Type': 'application/json',
        ...(auth ? { 'X-Generation-Pipeline-Token': 't'.repeat(64) } : {}) },
      body: JSON.stringify({ prompt, operation_id: requestId, user_id: String(user._id), job_id: job }),
    }));
  }
  assert.equal((await review('safe caption', false)).status, 403);
  assert.equal((await review('safe caption', true, 'f'.repeat(32))).status, 409);
  assert.equal((await (await review('safe scene caption')).json()).allowed, true);
  const denied = await (await review('blockedtest scene caption')).json();
  assert.equal(denied.allowed, false);
  assert.deepEqual(denied.moderation, { code: 'MODERATION_BLOCKED', stage: 'expanded', source: 'term', category: 'sexual' });
  await GenerationRequest.updateOne({ operationId: requestId }, { $set: { state: 'failed' } });
  assert.equal((await review('safe scene caption')).status, 409);
});

test('expanded-caption admin bypass honors current DB role and the enabled policy', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  process.env.GENERATION_PIPELINE_TOKEN = 't'.repeat(64);
  await ModerationPolicy.updateOne({ key: 'default' }, { $set: { adminBypass: true } });
  moderation.invalidateModerationPolicyCache();
  modelReviewBlocked = true;
  const { user, token } = await createUser('flux3-admin-review', 'admin');
  const requestId = operationPrefix + '000000000904';
  const jobId = '90400000000000000000000000000001';
  successfulJob(jobId);
  const submitted = await generateRoute.POST(new NextRequest('http://localhost/api/generate', {
    method: 'POST', headers: { Cookie: 'session=' + token, 'Content-Type': 'application/json', Prefer: 'respond-async' },
    body: JSON.stringify({ ...baseBody(requestId, 'blockedtest original prompt'), steps: 16 }),
  }));
  assert.equal(submitted.status, 202);
  assert.equal(modelReviewCalls, 0, 'admin original request bypass must not call Qwen');

  const review = (prompt: string, job = jobId, owner = String(user._id)) => captionRoute.POST(new NextRequest(
    'http://localhost/api/internal/prompt-moderation', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Generation-Pipeline-Token': 't'.repeat(64) },
      body: JSON.stringify({ prompt, operation_id: requestId, user_id: owner, job_id: job,
        isAdmin: true, role: 'admin' }),
    }));
  const blockedCaption = 'blockedtest expanded scene caption';
  assert.equal((await (await review(blockedCaption)).json()).allowed, true);
  assert.equal(modelReviewCalls, 0, 'admin expanded caption bypass must not call Qwen');
  assert.equal((await review(blockedCaption, 'f'.repeat(32))).status, 409, 'admin bypass cannot bypass job ownership');
  assert.equal((await review(blockedCaption, jobId, 'f'.repeat(24))).status, 409);

  await ModerationPolicy.updateOne({ key: 'default' }, { $set: { adminBypass: false } });
  moderation.invalidateModerationPolicyCache();
  assert.equal((await (await review(blockedCaption)).json()).allowed, false, 'disabled bypass restores term checking');
  assert.equal((await (await review('ordinary-looking expanded caption')).json()).allowed, false, 'disabled bypass restores Qwen');
  assert.equal(modelReviewCalls, 1);

  await ModerationPolicy.updateOne({ key: 'default' }, { $set: { adminBypass: true } });
  moderation.invalidateModerationPolicyCache();
  for (const role of ['user', 'pro']) {
    await User.updateOne({ _id: user._id }, { $set: { role } });
    assert.equal((await (await review(blockedCaption)).json()).allowed, false, `${role} cannot spoof admin role`);
    assert.equal((await (await review('ordinary-looking expanded caption')).json()).allowed, false, `${role} still goes through Qwen`);
  }
  assert.equal(modelReviewCalls, 3);
});

test('blocked input explains the term or AI decision and never reserves credits', async () => {
  const { user, token } = await createUser('moderation-message-input');
  for (const [suffix, prompt, source] of [
    ['911', 'blockedtest input', 'term'], ['912', 'ordinary-looking input', 'ai'],
  ]) {
    modelReviewBlocked = true;
    const id = operationPrefix + '000000000' + suffix;
    const result = await generateRoute.POST(jsonRequest(token, baseBody(id, prompt)));
    assert.equal(result.status, 400);
    const body = await result.json();
    assert.equal(body.code, 'MODERATION_BLOCKED');
    assert.equal(body.moderation.stage, 'input');
    assert.equal(body.moderation.source, source);
    assert.match(body.error, /입력한 설명/);
    assert.equal(await CreditOperation.countDocuments({ operationId: id }), 0);
  }
  assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
});

test('expanded moderation causes survive async recovery, reload and released reservations', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  const { user, token } = await createUser('moderation-message-expanded');
  for (const [index, code] of ['MODERATION_BLOCKED', 'MODERATION_UNAVAILABLE'].entries()) {
    const id = operationPrefix + (index === 0 ? '000000000913' : '000000000914');
    const jobId = index === 0 ? '91300000000000000000000000000001' : '91400000000000000000000000000001';
    const error = JSON.stringify({ code, stage: 'expanded', source: index === 0 ? 'ai' : 'service', category: 'sexual' });
    successfulJob(jobId);
    const handler = fetchHandler;
    fetchHandler = async (url, init) => new URL(url).pathname === '/jobs/' + jobId
      ? Response.json({ job_id: jobId, state: 'failed', error })
      : handler(url, init);
    const submitted = await generateRoute.POST(new NextRequest('http://localhost/api/generate', {
      method: 'POST', headers: { Cookie: 'session=' + token, 'Content-Type': 'application/json', Prefer: 'respond-async' },
      body: JSON.stringify({ ...baseBody(id), steps: 16 }),
    }));
    assert.equal(submitted.status, 202);
    for (let pass = 0; pass < 2; pass++) {
      const response = await generateRoute.GET(new NextRequest('http://localhost/api/generate?requestId=' + id, {
        headers: { Cookie: 'session=' + token },
      }));
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.terminal, true);
      assert.equal(body.code, code);
      assert.equal(body.moderation.stage, 'expanded');
      assert.match(body.error, index === 0 ? /구체화한 설명/ : /콘텐츠 차단 판정은 아닙니다/);
      assert.match(body.error, /최종 차감된 크레딧은 없습니다/);
    }
    const row = await GenerationRequest.findOne({ operationId: id }).lean<{ failureCode: string }>();
    assert.ok(row?.failureCode.startsWith(code + ':expanded:'));
    assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
    const replay = await generateRoute.POST(jsonRequest(token, { ...baseBody(id), steps: 16 }));
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).code, code);
  }
});

test('synchronous expanded moderation failure returns a clear reason after release', async () => {
  process.env.FLUCTION_GENERATION_ENGINE = 'flux3';
  const { user, token } = await createUser('moderation-message-sync');
  const id = operationPrefix + '000000000915';
  const jobId = '91500000000000000000000000000001';
  successfulJob(jobId);
  const handler = fetchHandler;
  fetchHandler = async (url, init) => new URL(url).pathname === '/jobs/' + jobId
    ? Response.json({ job_id: jobId, state: 'failed', error: JSON.stringify({
      code: 'MODERATION_BLOCKED', stage: 'expanded', source: 'term', category: 'sexual',
    }) }) : handler(url, init);
  const response = await generateRoute.POST(jsonRequest(token, { ...baseBody(id), steps: 16 }));
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.code, 'MODERATION_BLOCKED');
  assert.match(body.error, /차단 단어 기준/);
  assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
});

test('paused GPU rejects new generation before moderation or a credit reservation', async () => {
  const { user, token } = await createUser('gpu-paused-preflight');
  const id = operationPrefix + '000000000921';
  pausedFixture = true;
  const response = await generateRoute.POST(jsonRequest(token, baseBody(id)));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, 'AI_PAUSED');
  assert.equal(body.noSubmission, true);
  assert.equal(body.terminal, true);
  assert.match(body.error, /GPU 서버가 다른 작업/);
  assert.equal(modelReviewCalls, 0);
  assert.equal(await GenerationRequest.countDocuments({ operationId: id }), 0);
  assert.equal(await CreditOperation.countDocuments({ operationId: id }), 0);
  assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
});

test('pause between preflight and broker admission releases credits, not a recovery loop', async () => {
  const { user, token } = await createUser('gpu-paused-race');
  const id = operationPrefix + '000000000922';
  fetchHandler = async (url, init) => {
    const path = new URL(url).pathname;
    if (path.startsWith('/jobs/by-request/')) return new Response(null, { status: 404 });
    if (path === '/jobs' && init?.method === 'POST') {
      return Response.json({ detail: { code: 'AI_PAUSED', message: 'operator pause' } }, { status: 503 });
    }
    throw new Error('unexpected fixture request: ' + path);
  };
  const response = await generateRoute.POST(jsonRequest(token, baseBody(id)));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, 'AI_PAUSED');
  assert.equal(body.terminal, true);
  assert.equal(body.pending, undefined);
  const row = await GenerationRequest.findOne({ operationId: id }).lean<{ state: string; failureCode: string }>();
  assert.equal(row?.state, 'released');
  assert.equal(row?.failureCode, 'AI_PAUSED');
  assert.equal((await engine.getCreditAccount(String(user._id))).balances.available, 1000);
});

test('an old unaccepted request reports GPU allocation while paused, preserving its uncertain state', async () => {
  const { user, token } = await createUser('gpu-paused-old-request');
  const id = operationPrefix + '000000000923';
  const hash = createHash('sha256').update('safe pending prompt').digest('hex');
  const quote = credits.quoteGenerationCredits({ profile: 'turbo', steps: 8, quality: 'low', hasReferenceImage: false, prompt: 'safe pending prompt' });
  await GenerationRequest.create({ operationId: id, userId: user._id, state: 'submitting', requestHash: hash,
    promptHash: hash, prompt: 'safe pending prompt', profile: 'turbo', engine: 'flux2', steps: 8,
    ratio: '1:1', quality: 'low', requestedSeed: 7, resolvedSeed: 7, hasReferenceImage: false });
  await engine.reserveGenerationCredits({ userId: String(user._id), operationId: id, quote });
  pausedFixture = true;
  fetchHandler = async (url) => {
    if (new URL(url).pathname.startsWith('/jobs/by-request/')) return new Response(null, { status: 404 });
    throw new Error('unexpected fixture request: ' + url);
  };
  const response = await generateRoute.GET(new NextRequest('http://localhost/api/generate?requestId=' + id, { headers: { Cookie: 'session=' + token } }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.code, 'AI_PAUSED');
  assert.equal(body.needsRequestReplay, undefined);
  assert.equal(body.terminal, false);
  assert.equal(body.jobId, null);
  assert.doesNotMatch(body.error, /생성 중|작업은 계속|재전송/);
  assert.equal((await CreditOperation.findOne({ operationId: id }).lean<{ state: string }>())?.state, 'reserved');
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
    activeGenerationRequestIds: string[]; dailyCount: number;
  }>();
  assert.equal(operation?.state, 'committed');
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
  assert.equal(saved?.dailyCount, 1);
  assert.equal(Object.hasOwn(saved!, 'totalCount'), false);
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
