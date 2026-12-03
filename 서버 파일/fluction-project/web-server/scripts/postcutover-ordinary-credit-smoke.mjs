#!/usr/bin/env node

/**
 * Post-cutover production smoke for one disposable ordinary user.
 *
 * With no --execute flag this only prints the plan. Execution needs the exact environment
 * confirmation below. It never reads .env files, cookies, or JWTs and never uses admin/PRO.
 * Self-delete removes User, Generation history, and GeneratedImageAccess. Financial operation
 * and request records remain as audit evidence; GPU output uses the existing 60-minute cleanup.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const ORIGIN = process.env.FLUCTION_SMOKE_ORIGIN || 'http://127.0.0.1:3000';
const CONFIRM = 'RUN_POST_CUTOVER_ORDINARY_CREDIT_SMOKE';
const TERMS_VERSION = '2026-09-03';
const PRIVACY_VERSION = '2026-09-03';
const RECOVERY_MS = 10 * 60 * 1000;
const PLAN = `
FLUCTION ordinary-credit production smoke (PLAN ONLY)

Fixed target: ${ORIGIN}

1. Register one unique disposable ordinary account and log in normally.
2. Assert ordinary/non-PRO/non-admin state and 1,000 daily credits.
3. Assert the server Turbo/8-step/low quote is 100 credits.
4. Generate once, recovering with GET and the same UUID if needed.
5. Assert 1,000 -> 900 with no lifetime counter and decode the protected image in Chrome.
6. Replay the identical requestId/body; assert the same job and no second charge/count.
7. Save, read, and delete an owner-only history thumbnail.
8. Self-delete the disposable account; assert auth/login fail and its image URL is 404.

Cleanup: User + Generation history + GeneratedImageAccess are removed. CreditOperation and
GenerationRequest remain as audit records. GPU output expires through the existing 60-minute
timer. No DB, private LB, admin, cookie/JWT extraction, or PRO endpoint is used.

Writes require BOTH --execute and:
FLUCTION_PRODUCTION_SMOKE_CONFIRM=${CONFIRM}

FLUCTION_SMOKE_PASSWORD is required (16-100 chars; upper/lower/digit/special). Optional
FLUCTION_SMOKE_USERNAME must start with smk and contain 4-20 alphanumeric characters.
`;

if (!process.argv.includes('--execute')) {
  process.stdout.write(PLAN.trimStart());
  process.exit(0);
}
if (process.env.FLUCTION_PRODUCTION_SMOKE_CONFIRM !== CONFIRM) {
  throw new Error('Refusing production writes: exact confirmation is required');
}

const password = process.env.FLUCTION_SMOKE_PASSWORD || '';
assert.ok(password.length >= 16 && password.length <= 100, 'password must contain 16-100 characters');
assert.match(password, /[A-Z]/, 'password needs uppercase');
assert.match(password, /[a-z]/, 'password needs lowercase');
assert.match(password, /[0-9]/, 'password needs a digit');
assert.match(password, /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]/, 'password needs a special character');
assert.ok(!/[\r\n]/.test(password), 'password must not contain CR/LF');
const automaticUsername = `smk${new Date().toISOString().replace(/\D/g, '').slice(2, 14)}${randomBytes(2).toString('hex')}`;
const username = process.env.FLUCTION_SMOKE_USERNAME || automaticUsername;
assert.match(username, /^smk[a-zA-Z0-9]{1,17}$/, 'username must be 4-20 alphanumeric chars beginning with smk');

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const launchOptions = { headless: true };
if (process.env.CHROME_EXECUTABLE_PATH) launchOptions.executablePath = process.env.CHROME_EXECUTABLE_PATH;

let browser;
let context;
let registeredUserId = null;
let deleted = false;

try {
  browser = await chromium.launch(launchOptions);
  context = await browser.newContext({ baseURL: ORIGIN });
  const api = context.request;
  log('start', { target: ORIGIN, username });

  const config = await readJson(api.get(endpoint('/api/generate/config')), 'config', [200]);
  assert.equal(config.profile?.id, 'turbo');
  assert.equal(config.account, null);
  assert.ok(config.profiles?.some((p) => p.id === 'turbo' && p.fixedSteps && p.defaultSteps === 8));

  const registration = await readJson(api.post(endpoint('/api/auth/register'), { data: {
    username, password, passwordConfirm: password, email: '', acceptTerms: true, acceptPrivacy: true,
    termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION,
  }}), 'register', [201]);
  assert.equal(typeof registration.userId, 'string');
  registeredUserId = registration.userId;
  await login(api);

  const initial = await me(api);
  assertOwner(initial);
  assert.equal(Object.hasOwn(initial, 'totalCount'), false);
  assertBalance(initial.account, 1000);

  const prompt = `A clean geometric green light study on a dark background, product visualization, no text. ${username}`;
  const seed = randomInt(1, 0x7fffffff);
  const requestId = randomUUID();
  const generationBody = { requestId, prompt, ratio: '1:1', quality: 'low', profile: 'turbo', steps: 8, seed };
  const quote = await readJson(api.post(endpoint('/api/generate/quote'), { data: {
    prompt, quality: 'low', profile: 'turbo', steps: 8, hasReferenceImage: false,
  }}), 'quote', [200]);
  assert.equal(quote.profile?.id, 'turbo');
  assert.equal(quote.profile?.defaultSteps, 8);
  assert.equal(quote.quote?.totalCredits, 100);
  assert.equal(quote.nominalCredits, 100);
  assert.equal(quote.payableCredits, 100);
  assert.equal(quote.account?.balances?.available, 1000);

  const first = await generateAndRecover(api, generationBody);
  assert.equal(first.requestId, requestId);
  assert.match(first.job_id, /^[a-f0-9]{32}$/);
  assert.equal(first.generation?.profile?.id, 'turbo');
  assert.equal(first.generation?.steps, 8);
  assert.equal(first.generation?.credits, 100);
  assert.equal(first.payableCredits, 100);
  assert.ok(Array.isArray(first.images) && first.images.length > 0);
  const imagePath = ownedImagePath(first.images[0], first.job_id);

  const afterFirst = await me(api);
  assertOwner(afterFirst);
  assertBalance(afterFirst.account, 900);
  assert.equal(Object.hasOwn(afterFirst, 'totalCount'), false);
  const image = await inspectImage(context, imagePath);
  log('image-ok', { contentType: image.contentType, bytes: image.bytes,
    width: image.width, height: image.height, sha256: image.sha256 });

  const replay = await readJson(api.post(endpoint('/api/generate'), { data: generationBody, timeout: 90_000 }),
    'same-requestId replay', [200]);
  assert.equal(replay.requestId, requestId);
  assert.equal(replay.job_id, first.job_id);
  assert.equal(replay.account?.balances?.available, 900);
  const afterReplay = await me(api);
  assertBalance(afterReplay.account, 900);
  assert.equal(Object.hasOwn(afterReplay, 'totalCount'), false);

  assert.deepEqual((await history(api)).items, []);
  await readJson(api.post(endpoint('/api/history'), { data: {
    prompt, ratio: '1:1', quality: 'low', profile: 'turbo', steps: 8, seed, credits: 100,
    thumbnail: image.thumbnail,
  }}), 'history create', [200]);
  const saved = (await history(api)).items.find((item) => item.prompt === prompt);
  assert.ok(saved, 'created history item must be readable by its owner');
  assert.equal(saved.steps, 8);
  assert.equal(saved.seed, seed);
  const historyDelete = await readJson(api.delete(endpoint('/api/history'), { data: { ids: [saved.id] } }),
    'history delete', [200]);
  assert.equal(historyDelete.deleted, 1);
  assert.deepEqual((await history(api)).items, []);

  await deleteOwnAccount(api);
  deleted = true;
  assert.equal((await api.get(endpoint('/api/auth/me'))).status(), 401);
  assert.equal((await api.get(endpoint(imagePath))).status(), 404);
  assert.equal((await api.post(endpoint('/api/auth/login'), { data: { username, password } })).status(), 401);
  log('pass', { username, requestId, jobId: first.job_id, balance: '1000->900', replayCharged: false,
    cleanup: 'self-delete complete; audit retained; GPU output expires within 60 minutes' });
} finally {
  if (registeredUserId && !deleted && context) {
    try {
      const cleanup = await bestEffortDelete(context.request);
      log('cleanup-ok', { username, ...cleanup });
    } catch (error) {
      process.stderr.write(`CLEANUP_REQUIRED username=${username} reason=${safeMessage(error)}\n`);
    }
  }
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
}

function endpoint(path) {
  const value = new URL(path, ORIGIN);
  assert.equal(value.origin, ORIGIN, 'request must stay on the fixed production origin');
  return value.href;
}
function log(event, details = {}) { process.stdout.write(`${JSON.stringify({ event, ...details })}\n`); }
function safeMessage(error) {
  return error instanceof Error ? error.message.replace(/[\r\n]+/g, ' ').slice(0, 240) : 'unknown error';
}
function sanitizedSnippet(text) {
  return text
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\b(authorization|cookie|set-cookie|password|token|jwt)\s*[:=]\s*\S+/gi, '$1=[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]{10,}){1,2}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}
function retryAfterMs(headers) {
  const raw = headers['retry-after'];
  if (!raw) return null;
  if (/^\d+$/.test(raw.trim())) return Number(raw.trim()) * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}
async function decodeResponse(response) {
  const status = response.status();
  const headers = response.headers();
  const contentType = headers['content-type'] || 'unknown';
  const text = await response.text();
  try {
    return { status, contentType, retryAfterMs: retryAfterMs(headers), value: text ? JSON.parse(text) : {} };
  } catch {
    return { status, contentType, retryAfterMs: retryAfterMs(headers), value: null,
      snippet: sanitizedSnippet(text) };
  }
}
function responseError(label, decoded) {
  const format = decoded.value === null
    ? `non-JSON snippet=${JSON.stringify(decoded.snippet || '')}`
    : `error=${JSON.stringify(String(decoded.value.error || 'unknown').slice(0, 160))}`;
  return new Error(`${label}: HTTP ${decoded.status} content-type=${decoded.contentType} ${format}`);
}
async function readJson(responsePromise, label, statuses) {
  const decoded = await decodeResponse(await responsePromise);
  if (decoded.value === null || !statuses.includes(decoded.status)) throw responseError(label, decoded);
  return decoded.value;
}
async function login(api) {
  await readJson(api.post(endpoint('/api/auth/login'), { data: { username, password } }), 'login', [200]);
}
async function me(api) { return readJson(api.get(endpoint('/api/auth/me')), 'auth/me', [200]); }
function assertOwner(value) {
  assert.equal(value.userId, registeredUserId);
  assert.equal(value.username, username);
  assert.equal(value.role, 'user');
  assert.equal(value.account?.isAdmin, false);
  assert.equal(value.account?.membership?.active, false);
  assert.equal(value.account?.membership?.tier, 'ordinary');
  assert.equal(value.account?.canUseAdvanced, false);
}
function assertBalance(account, available) {
  assert.equal(account?.balances?.available, available);
  assert.equal(account?.balances?.ordinary, available);
  assert.equal(account?.balances?.pro, 0);
  assert.equal(account?.balances?.compensation, 0);
  assert.equal(account?.balances?.reserved, 0);
}
async function generateAndRecover(api, body) {
  let initial = null;
  let firstDelayMs = 2000;
  let response = null;
  try {
    response = await api.post(endpoint('/api/generate'), { data: body, timeout: 420_000 });
  } catch (error) {
    log('generate-connection-recovery', { reason: safeMessage(error), requestId: body.requestId });
  }
  if (response) {
    const decoded = await decodeResponse(response);
    const recoverableStatus = decoded.status === 202 || decoded.status === 429
      || (decoded.status >= 500 && decoded.status <= 599);
    if (decoded.value !== null && decoded.status === 200
      && decoded.value.pending !== true && decoded.value.terminal !== false) return decoded.value;
    if (!recoverableStatus) throw responseError('generate POST', decoded);
    initial = decoded.value;
    firstDelayMs = decoded.retryAfterMs ?? 2000;
    log('generate-get-recovery', {
      requestId: body.requestId,
      status: decoded.status,
      contentType: decoded.contentType,
      retryAfterMs: decoded.retryAfterMs,
      ...(decoded.value === null ? { snippet: decoded.snippet } : { code: decoded.value.code || null }),
    });
  }
  const deadline = Date.now() + RECOVERY_MS;
  let delayMs = firstDelayMs;
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, remaining)));
    const decoded = await decodeResponse(await api.get(
      endpoint(`/api/generate?requestId=${encodeURIComponent(body.requestId)}`), { timeout: 30_000 }));
    if (decoded.status === 429 || (decoded.status >= 500 && decoded.status <= 599)) {
      delayMs = decoded.retryAfterMs ?? 2000;
      log('recovery-retry', {
        requestId: body.requestId,
        status: decoded.status,
        contentType: decoded.contentType,
        retryAfterMs: decoded.retryAfterMs,
        ...(decoded.value === null ? { snippet: decoded.snippet } : { code: decoded.value.code || null }),
      });
      continue;
    }
    if (decoded.value === null) throw responseError('generation GET recovery', decoded);
    if (decoded.status === 200 && decoded.value.terminal === true
      && decoded.value.resultState === 'delivered') return decoded.value;
    if (decoded.status === 200 && decoded.value.pending === true) {
      delayMs = decoded.retryAfterMs ?? 2000;
      continue;
    }
    throw responseError(`generation GET recovery state=${decoded.value.resultState || initial?.resultState || 'unknown'}`,
      decoded);
  }
  throw new Error(`recovery exceeded ${RECOVERY_MS / 1000}s for requestId=${body.requestId}`);
}
function ownedImagePath(value, jobId) {
  const parsed = new URL(value, ORIGIN);
  assert.equal(parsed.origin, ORIGIN);
  assert.equal(parsed.pathname, '/api/image');
  assert.equal(parsed.searchParams.get('job'), jobId);
  assert.equal(parsed.searchParams.get('image'), '0');
  return parsed.pathname + parsed.search;
}
async function inspectImage(browserContext, path) {
  const response = await browserContext.request.get(endpoint(path), { timeout: 90_000 });
  assert.equal(response.status(), 200);
  const contentType = response.headers()['content-type'] || '';
  assert.match(contentType, /^image\/(png|jpeg|webp)(?:;|$)/i);
  const bytes = await response.body();
  assert.ok(bytes.length > 512);
  const page = await browserContext.newPage();
  try {
    await page.goto(endpoint('/generate'), { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const decoded = await page.evaluate(async (imageUrl) => {
      const response = await fetch(imageUrl, { credentials: 'include', cache: 'no-store' });
      if (!response.ok) throw new Error(`image fetch HTTP ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      const scale = Math.min(1, 200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const result = { width: bitmap.width, height: bitmap.height, thumbnail: canvas.toDataURL('image/png') };
      bitmap.close();
      return result;
    }, path);
    assert.ok(decoded.width > 0 && decoded.height > 0);
    assert.match(decoded.thumbnail, /^data:image\/png;base64,/);
    assert.ok(decoded.thumbnail.length < 200_000);
    return { contentType, bytes: bytes.length, width: decoded.width, height: decoded.height,
      thumbnail: decoded.thumbnail, sha256: createHash('sha256').update(bytes).digest('hex') };
  } finally { await page.close(); }
}
async function history(api) {
  const value = await readJson(api.get(endpoint('/api/history')), 'history read', [200]);
  assert.ok(Array.isArray(value.items));
  return value;
}
async function deleteOwnAccount(api) {
  assertOwner(await me(api));
  await readJson(api.post(endpoint('/api/user/delete'), { data: { password } }), 'self-delete', [200]);
}
async function bestEffortDelete(api) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response = await api.get(endpoint('/api/auth/me'));
    if (response.status() !== 200) {
      response = await api.post(endpoint('/api/auth/login'), { data: { username, password } });
      if (response.status() === 401) return { authMe: 'not-200', login: 401, accountAbsent: true };
      if (response.status() !== 200) {
        if (attempt < 3) continue;
        throw new Error(`cleanup login HTTP ${response.status()}`);
      }
    }
    const owner = await me(api);
    if (owner.userId !== registeredUserId || owner.username !== username) {
      throw new Error('cleanup refused: session is not the disposable owner');
    }
    response = await api.post(endpoint('/api/user/delete'), { data: { password } });
    if (response.status() === 200) {
      const afterDelete = await api.get(endpoint('/api/auth/me'));
      const afterLogin = await api.post(endpoint('/api/auth/login'), { data: { username, password } });
      if (afterDelete.status() !== 401 || afterLogin.status() !== 401) {
        throw new Error(`cleanup verification auth/me=${afterDelete.status()} login=${afterLogin.status()}`);
      }
      return { selfDelete: 200, authMe: 401, login: 401, accountAbsent: true };
    }
    if (attempt === 3) throw new Error(`cleanup self-delete HTTP ${response.status()}`);
  }
}
