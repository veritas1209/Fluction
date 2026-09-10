import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { SignJWT, generateKeyPair, exportSPKI } = require('jose');

const target = 'http://127.0.0.1:3027';
let serverProcess;
const artifactDir = 'C:/fluction-project/benchmark-artifacts/credit-ui';
await mkdir(artifactDir, { recursive: true });

const pair = await generateKeyPair('ES256', { extractable: true });
const key = pair.privateKey;
const publicPem = await exportSPKI(pair.publicKey);
serverProcess = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', '3027'], {
  cwd: process.cwd(),
  env: {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    NODE_ENV: 'development',
    GENERATION_RECOVERY_ENABLED: 'false',
    JWT_PUBLIC_KEY: publicPem,
    MONGODB_URI: 'mongodb://127.0.0.1:1/blocked-credit-ui-test',
    LOAD_BALANCER_URL: 'http://127.0.0.1:1',
    LB_SHARED_TOKEN: 'blocked-credit-ui-test',
    WATERMARK_HMAC_KEY: 'blocked-credit-ui-test-only',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
await waitForServer(target, serverProcess);
const session = await new SignJWT({ userId: 'credit-ui-fixture', username: 'fixture-admin' })
  .setProtectedHeader({ alg: 'ES256' })
  .setIssuer('limbus-app')
  .setAudience('limbus-users')
  .setIssuedAt()
  .setExpirationTime('15m')
  .sign(key);

const expiry = '2026-10-08T00:00:00.000Z';
const baseAccount = {
  policyVersion: 'fluction-credits-v1',
  balances: { ordinary: 1000, pro: 53000, compensation: 0, available: 54000, reserved: 0 },
  ordinary: { expiresAt: '2026-09-09T00:00:00.000Z', nextGrantAt: '2026-09-09T00:00:00.000Z', dailyGrant: 1000 },
  pro: { dailyGrant: 3000, periodGrant: 50000 },
  membership: { tier: 'pro', state: 'active-pro', active: true, periodId: 'fixture-period', startedAt: '2026-09-08T00:00:00.000Z', expiresAt: expiry },
  isAdmin: false,
  canUseAdvanced: true,
};
const adminAccount = { ...baseAccount, isAdmin: true };
const profiles = [
  { id: 'turbo', label: 'FLUX.2-dev Turbo', defaultSteps: 8, minSteps: 8, maxSteps: 8, fixedSteps: true },
  { id: 'base-dev', label: 'FLUX.2-dev', defaultSteps: 28, minSteps: 10, maxSteps: 40, fixedSteps: false },
];

function quoteFor(body) {
  const lines = [];
  if (body.profile === 'base-dev') {
    lines.push({ code: 'PROFILE_BASE_DEV', credits: 150 });
    if (body.steps > 28) lines.push({ code: 'EXTRA_STEPS', credits: (body.steps - 28) * 10, quantity: body.steps - 28 });
  } else lines.push({ code: 'PROFILE_TURBO', credits: 100 });
  if (body.quality === 'high') lines.push({ code: 'HIGH_RESOLUTION', credits: 30 });
  if (body.hasReferenceImage) lines.push({ code: 'REFERENCE_IMAGE', credits: 30 });
  const promptCodePoints = Array.from(body.prompt.trim()).length;
  if (promptCodePoints >= 1000) lines.push({ code: 'LONG_PROMPT', credits: 20 });
  const totalCredits = lines.reduce((sum, line) => sum + line.credits, 0);
  const account = body.prompt.includes('admin-exempt')
    ? adminAccount
    : body.prompt.includes('insufficient')
    ? { ...baseAccount, balances: { ...baseAccount.balances, ordinary: 10, pro: 0, available: 10 } }
    : baseAccount;
  return {
    quote: {
      policyVersion: 'fluction-credits-v1',
      totalCredits,
      lines,
      request: { profile: body.profile, steps: body.steps, quality: body.quality, hasReferenceImage: body.hasReferenceImage, promptCodePoints },
      requiresActivePro: body.profile === 'base-dev',
    },
    profile: profiles.find((profile) => profile.id === body.profile),
    availableProfiles: profiles,
    payableCredits: account.isAdmin ? 0 : totalCredits,
    nominalCredits: totalCredits,
    account,
  };
}

async function installFixtures(page) {
  const recovery = { requestId: null, statusCalls: 0 };
  await page.route('**/api/**', (route) => route.fulfill({
    status: 418,
    contentType: 'application/json',
    body: JSON.stringify({ error: `Unmocked API blocked: ${new URL(route.request().url()).pathname}` }),
  }));
  await page.route('**/api/generate**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/api/generate') return route.fallback();
    if (route.request().method() === 'POST') {
      const contentType = route.request().headers()['content-type'] || '';
      const requestId = contentType.includes('application/json')
        ? route.request().postDataJSON().requestId
        : route.request().postData()?.match(/name="requestId"\r?\n\r?\n([^\r\n]+)/)?.[1];
      assert.equal(typeof requestId, 'string', 'generation requestId must be present');
      recovery.requestId = requestId;
      return route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ pending: true, code: 'GENERATION_PENDING', requestId, jobId: 'fixture-job' }),
      });
    }
    recovery.statusCalls += 1;
    assert.equal(url.searchParams.get('requestId'), recovery.requestId);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(recovery.statusCalls < 2
        ? { requestId: recovery.requestId, operationState: 'reserved', jobId: 'fixture-job', jobState: 'running', resultState: 'submitted', quote: null, account: baseAccount, images: [] }
        : { requestId: recovery.requestId, operationState: 'committed', jobId: 'fixture-job', jobState: 'done', resultState: 'delivered', quote: null, account: baseAccount, images: ['/gallery/sunrise-v2.webp'] }),
    });
  });
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ userId: 'credit-ui-fixture', username: 'fixture-admin', email: 'fixture@example.com', role: 'admin', totalCount: 37, createdAt: '2026-01-01T00:00:00.000Z', account: baseAccount }),
  }));
  await page.route('**/api/generate/config', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ profile: profiles[0], availableProfiles: profiles }),
  }));
  await page.route('**/api/generate/quote', async (route) => {
    const body = route.request().postDataJSON();
    await new Promise((resolve) => setTimeout(resolve, 180));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(quoteFor(body)) });
  });
  await page.route('**/api/admin/stats', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ totalUsers: 1, todayUsers: 1, todayCount: 2, totalCount: 37 }) }));
  await page.route('**/api/admin/users*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ users: [{ id: 'fixture-user', username: 'membership-fixture', email: 'pro@example.com', role: 'pro', totalCount: 37, inFlight: false, createdAt: '2026-01-01T00:00:00.000Z', account: baseAccount }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }),
  }));
  await page.route('**/api/admin/users/*/membership', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{"error":"fixture response uncertain"}',
  }));
  await page.route('**/api/admin/alerts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/admin/moderation', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"fixture unavailable"}' }));
  await page.route('**/api/monitoring/alerts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  return recovery;
}

const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  await context.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const recovery = await installFixtures(page);
  await page.goto(`${target}/generate`, { waitUntil: 'networkidle' });

  const prompt = '가'.repeat(1000);
  await page.locator('textarea').fill(prompt);
  await page.locator('input[type=file]').setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  await page.getByRole('button', { name: '설정 열기' }).click();
  const mobilePanel = page.locator('.panel-mobile');
  await mobilePanel.getByRole('button', { name: 'High', exact: true }).click();
  await page.getByText('180 C', { exact: true }).waitFor();
  assert.match(await page.locator('.credit-quote').innerText(), /Turbo 모델[\s\S]*고해상도[\s\S]*참조 이미지[\s\S]*긴 프롬프트/);

  await mobilePanel.getByRole('radio', { name: /ADVANCED · DEV/ }).click();
  const slider = mobilePanel.locator('input[type=range]');
  await slider.fill('40');
  assert.equal(await page.getByRole('button', { name: '이미지 편집' }).isDisabled(), true, 'submit must disable while quote is stale');
  await page.getByText('350 C', { exact: true }).waitFor();
  assert.match(await page.locator('.credit-quote').innerText(), /추가 steps × 12[\s\S]*\+120/);
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'mobile layout must not overflow');
  assert.equal(await page.evaluate(() => document.fonts.check('16px "Gyeonggi Title"')), true, 'Korean body font must be available');
  await page.screenshot({ path: `${artifactDir}/generate-mobile-350.png`, fullPage: true });
  await page.screenshot({ path: `${artifactDir}/generate-mobile-350.jpg`, type: 'jpeg', quality: 35, fullPage: false });

  await page.getByRole('button', { name: '닫기' }).click();
  await page.screenshot({ path: `${artifactDir}/generate-mobile-quote-350.png`, fullPage: false });
  await page.screenshot({ path: `${artifactDir}/generate-mobile-quote-350.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  await page.getByRole('button', { name: '이미지 편집' }).click();
  await page.locator('.result-box-result img').waitFor({ timeout: 25_000 });
  assert.equal(recovery.statusCalls >= 2, true, '202 response must poll GET with the same requestId');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fluction:pending-generation:v1')), null, 'terminal delivery must clear the recovery record');

  const reloadRequestId = '11111111-1111-4111-8111-111111111111';
  recovery.requestId = reloadRequestId;
  recovery.statusCalls = 0;
  await page.evaluate(({ key, requestId }) => {
    sessionStorage.setItem(key, JSON.stringify({ requestId, ownerUserId: 'different-user' }));
  }, { key: 'fluction:pending-generation:v1', requestId: reloadRequestId });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => sessionStorage.getItem('fluction:pending-generation:v1') === null);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fluction:pending-generation:v1')), null, 'another account recovery record must be cleared');
  assert.equal(await page.getByRole('button', { name: '같은 작업에 다시 연결' }).count(), 0, 'another account recovery controls must stay hidden');

  await page.evaluate(({ key, requestId }) => {
    sessionStorage.setItem(key, JSON.stringify({ requestId, ownerUserId: 'credit-ui-fixture' }));
  }, { key: 'fluction:pending-generation:v1', requestId: reloadRequestId });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '같은 작업에 다시 연결' }).click();
  await page.locator('.result-box-result img').waitFor({ timeout: 25_000 });
  assert.equal(recovery.statusCalls >= 2, true, 'reload recovery must poll GET without the original reference file');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fluction:pending-generation:v1')), null, 'reloaded terminal delivery must clear the recovery record');

  await page.locator('textarea').fill('insufficient');
  await page.getByText(/크레딧이 부족합니다/).waitFor();
  assert.equal(await page.getByRole('button', { name: '이미지 생성' }).isDisabled(), true);

  await page.goto(`${target}/mypage`, { waitUntil: 'networkidle' });
  await page.getByText('반환 적립금', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'mypage credit buckets must fit mobile');

  await page.goto(`${target}/admin`, { waitUntil: 'networkidle' });
  page.setDefaultTimeout(8_000);
  await page.getByText('membership-fixture', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /membership-fixture/ });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /1개월 갱신/);
  assert.match(await dialog.innerText(), /50,000 C 지급/);
  assert.match(await dialog.innerText(), /2026/);
  assert.equal(await dialog.getByRole('button', { name: 'USER', exact: true }).isDisabled(), true, 'legacy PRO role must map to non-admin USER selection');
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'admin mobile layout must not overflow');
  await page.screenshot({ path: `${artifactDir}/admin-membership-mobile.png`, fullPage: true });
  await page.screenshot({ path: `${artifactDir}/admin-membership-mobile.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  page.once('dialog', (confirmation) => confirmation.accept());
  await dialog.getByRole('button', { name: '1개월 갱신' }).click();
  await dialog.getByText(/처리 결과 미확정/).waitFor();
  assert.equal(await dialog.getByRole('button', { name: '닫기' }).isDisabled(), true, 'uncertain membership operation must block modal close');
  assert.equal(await dialog.getByRole('button', { name: '접근 회수' }).isDisabled(), true, 'uncertain operation must block a different membership intent');
  assert.equal(await dialog.getByRole('button', { name: '1개월 갱신' }).isDisabled(), false, 'same membership intent must remain retryable');
  const actionableErrors = errors.filter((message) => !message.includes("Hydration failed because the server rendered HTML didn't match the client"));
  assert.deepEqual(actionableErrors, []);
  await context.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await desktop.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const desktopPage = await desktop.newPage();
  await installFixtures(desktopPage);
  await desktopPage.goto(`${target}/generate`, { waitUntil: 'networkidle' });
  await desktopPage.locator('textarea').fill('가'.repeat(1000));
  await desktopPage.locator('input[type=file]').setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  await desktopPage.locator('.panel-desktop').getByRole('button', { name: 'High', exact: true }).click();
  await desktopPage.getByText('180 C', { exact: true }).waitFor();
  assert.equal(await desktopPage.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'desktop layout must not overflow');
  await desktopPage.screenshot({ path: `${artifactDir}/generate-desktop-180.png`, fullPage: true });
  await desktopPage.screenshot({ path: `${artifactDir}/generate-desktop-180.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  await desktopPage.locator('textarea').fill('admin-exempt');
  const adminQuote = desktopPage.locator('.credit-quote');
  await adminQuote.getByText(/0 C · 명목 160 C/).waitFor();
  assert.match(await adminQuote.innerText(), /ADMIN 차감 면제 · 명목가는 기록됩니다[\s\S]*EXEMPT/);
  await desktop.close();

  console.log(JSON.stringify({ passed: ['turbo 180 C', 'advanced 350 C', 'stale quote disabled', 'insufficient disabled', '202 GET recovery', 'owner-scoped reload recovery', 'Gyeonggi font', 'mobile fit', 'mypage compensation bucket', 'desktop fit', 'admin exempt nominal price', 'admin role/membership retry safety'], knownCosmicBackgroundHydrationWarnings: errors.length - actionableErrors.length, artifacts: artifactDir }));
} finally {
  await browser.close();
  serverProcess?.kill();
}

async function waitForServer(url, child) {
  const timeoutAt = Date.now() + 30_000;
  let logs = '';
  child.stdout.on('data', (chunk) => { logs += chunk.toString(); });
  child.stderr.on('data', (chunk) => { logs += chunk.toString(); });
  while (Date.now() < timeoutAt) {
    if (child.exitCode !== null) throw new Error(`Next dev server exited early:\n${logs}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  child.kill();
  throw new Error(`Next dev server did not become ready:\n${logs}`);
}
