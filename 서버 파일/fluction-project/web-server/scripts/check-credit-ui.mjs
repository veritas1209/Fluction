import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { SignJWT, generateKeyPair, exportSPKI } = require('jose');

const target = 'http://127.0.0.1:3027';
let serverProcess;
const artifactDir = 'C:/fluction-project/benchmark-artifacts/reliability-ui-20260910';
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
const ordinaryAccount = {
  ...baseAccount,
  balances: { ordinary: 1000, pro: 0, compensation: 0, available: 1000, reserved: 0 },
  membership: { tier: 'ordinary', state: 'ordinary', active: false, periodId: null, startedAt: null, expiresAt: null },
  canUseAdvanced: false,
};
const adminAccount = { ...baseAccount, isAdmin: true };
const profiles = [
  { id: 'turbo', label: 'FLUX.2-dev Turbo', defaultSteps: 8, minSteps: 8, maxSteps: 8, fixedSteps: true },
  { id: 'base-dev', label: 'FLUX.2-dev', defaultSteps: 28, minSteps: 10, maxSteps: 40, fixedSteps: false },
];

function quoteFor(body, viewerAccount = baseAccount) {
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
    : viewerAccount;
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

async function installFixtures(page, viewerAccount = baseAccount) {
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
    if (!url.searchParams.has('requestId')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estimated_wait_seconds: 90, queue_length: 6 }) });
    recovery.statusCalls += 1;
    assert.equal(url.searchParams.get('requestId'), recovery.requestId);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(recovery.statusCalls < 2
        ? { requestId: recovery.requestId, operationState: 'reserved', jobId: 'fixture-job', jobState: 'running', resultState: 'submitted', quote: null, account: viewerAccount, images: [] }
        : { requestId: recovery.requestId, operationState: 'committed', jobId: 'fixture-job', jobState: 'done', resultState: 'delivered', quote: null, account: viewerAccount, images: ['/gallery/sunrise-v2.webp'] }),
    });
  });
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ userId: 'credit-ui-fixture', username: 'fixture-admin', email: 'fixture@example.com', role: viewerAccount.isAdmin ? 'admin' : viewerAccount.membership.active ? 'pro' : 'user', totalCount: 37, createdAt: '2026-01-01T00:00:00.000Z', account: viewerAccount }),
  }));
  await page.route('**/api/generate/active', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"request":null}' }));
  await page.route('**/api/generate/config', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ profile: profiles[0], profiles, generationProfiles: profiles,
      availableProfiles: viewerAccount.canUseAdvanced ? profiles : [profiles[0]], account: viewerAccount }),
  }));
  await page.route('**/api/generate/quote', async (route) => {
    const body = route.request().postDataJSON();
    await new Promise((resolve) => setTimeout(resolve, 180));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(quoteFor(body, viewerAccount)) });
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
  const ordinaryContext = await browser.newContext({ ...devices['Pixel 7'] });
  await ordinaryContext.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const ordinaryPage = await ordinaryContext.newPage();
  await installFixtures(ordinaryPage, ordinaryAccount);
  await ordinaryPage.goto(`${target}/generate`, { waitUntil: 'networkidle' });
  assert.equal(await ordinaryPage.getByText('AVAILABLE CREDIT', { exact: true }).count(), 0, 'left credit panel must be removed');
  assert.equal(await ordinaryPage.getByText('프롬프트를 입력하면 서버 견적이 표시됩니다.', { exact: true }).count(), 0,
    'idle quote sentence must be removed');
  assert.equal(await ordinaryPage.getByText(/Advanced 모델은 PRO 활성 기간에만/, { exact: false }).count(), 0,
    'PRO explanation must not be permanently visible');
  assert.equal(await ordinaryPage.locator('.prompt-credit-meter').innerText(), '—', 'idle quote must not look like 0 C');
  await ordinaryPage.getByRole('button', { name: '설정 열기' }).click();
  const ordinaryPanel = ordinaryPage.locator('.panel-mobile');
  const controlCopy = await ordinaryPanel.innerText();
  assert.doesNotMatch(controlCopy, /GENERATION|ONLINE|TURBO|DEV|FLUX|Low|Medium|High|\([A-Za-z]+\)/);
  for (const label of ['생성 방식', '화면 비율', '해상도', 'Steps', 'Seed']) assert.ok(controlCopy.toLowerCase().includes(label.toLowerCase()));
  const lockedAdvanced = ordinaryPanel.getByRole('button', { name: /ADVANCED · 프로 이용 안내 열기/ });
  assert.equal(await lockedAdvanced.isDisabled(), false, 'locked Advanced control must remain clickable');
  assert.equal(await lockedAdvanced.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(await lockedAdvanced.getAttribute('aria-checked'), null);
  await lockedAdvanced.click();
  const proLockDialog = ordinaryPage.getByRole('dialog', { name: 'ADVANCED' });
  await proLockDialog.waitFor();
  await proLockDialog.getByText('프로 멤버십 이용 기간에만 선택할 수 있습니다.', { exact: true }).waitFor();
  assert.equal(await lockedAdvanced.getAttribute('aria-checked'), null, 'locked model must not expose a selectable radio state');
  assert.equal(await ordinaryPanel.getByRole('radio', { name: /FAST/ }).getAttribute('aria-checked'), 'true');
  const confirmLock = proLockDialog.getByRole('button', { name: '확인' });
  await confirmLock.waitFor();
  assert.equal(await confirmLock.evaluate((node) => document.activeElement === node), true, 'dialog must receive focus');
  await ordinaryPage.keyboard.press('Tab');
  assert.equal(await confirmLock.evaluate((node) => document.activeElement === node), true, 'dialog focus must be trapped');
  await ordinaryPage.screenshot({ path: `${artifactDir}/generate-mobile-pro-lock.png`, fullPage: false });
  await ordinaryPage.screenshot({ path: `${artifactDir}/generate-mobile-pro-lock.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  await ordinaryPage.keyboard.press('Escape');
  await proLockDialog.waitFor({ state: 'detached' });
  await ordinaryPage.waitForFunction((node) => document.activeElement === node, await lockedAdvanced.elementHandle());
  assert.equal(await lockedAdvanced.evaluate((node) => document.activeElement === node), true, 'focus must return to locked trigger');
  assert.equal(await ordinaryPage.evaluate(() => document.body.style.overflow), '', 'dialog must restore body scrolling');
  await ordinaryPage.getByRole('button', { name: '닫기' }).click();
  await ordinaryPage.waitForFunction(() => document.querySelector('.panel-mobile').getBoundingClientRect().right <= 1);
  await assertCompactComposer(ordinaryPage);
  await ordinaryPage.screenshot({ path: `${artifactDir}/generate-mobile-idle.jpg`, type: 'jpeg', quality: 35, scale: 'css' });
  await ordinaryContext.close();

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
  await mobilePanel.getByRole('button', { name: '높음', exact: true }).click();
  await page.getByText('180 C', { exact: true }).waitFor();
  await page.getByRole('button', { name: '닫기' }).click();
  await assertCompactComposer(page);

  await page.getByRole('button', { name: '설정 열기' }).click();
  await mobilePanel.getByRole('radio', { name: /ADVANCED/ }).click();
  const slider = mobilePanel.locator('input[type=range]');
  await slider.fill('40');
  assert.equal(await page.getByRole('button', { name: '이미지 편집' }).isDisabled(), true, 'submit must disable while quote is stale');
  await page.getByText('350 C', { exact: true }).waitFor();
  const mobileCounter = await page.locator('.prompt-length').boundingBox();
  const mobileCost = await page.locator('.prompt-credit-meter').boundingBox();
  assert.ok(mobileCounter && mobileCost && mobileCounter.x < mobileCost.x, 'character count must be left of server quote');
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'mobile layout must not overflow');
  assert.equal(await page.evaluate(() => document.fonts.check('16px "Gyeonggi Title"')), true, 'Korean body font must be available');
  await page.screenshot({ path: `${artifactDir}/generate-mobile-350.png`, fullPage: true });
  await page.screenshot({ path: `${artifactDir}/generate-mobile-350.jpg`, type: 'jpeg', quality: 35, fullPage: false });

  await page.getByRole('button', { name: '닫기' }).click();
  await page.waitForFunction(() => document.querySelector('.panel-mobile').getBoundingClientRect().right <= 1);
  await assertCompactComposer(page);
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
  // Reload now resumes automatically, without a recovery button click.
  await page.locator('.result-box-result img').waitFor({ timeout: 25_000 });
  assert.equal(recovery.statusCalls >= 2, true, 'reload recovery must poll GET without the original reference file');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fluction:pending-generation:v1')), null, 'reloaded terminal delivery must clear the recovery record');

  await page.locator('textarea').fill('insufficient');
  await page.getByText(/크레딧이 부족합니다/).waitFor();
  assert.equal(await page.getByRole('button', { name: '이미지 생성' }).isDisabled(), true);

  await page.goto(`${target}/mypage`, { waitUntil: 'networkidle' });
  await page.getByText('반환 적립금', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'mypage credit buckets must fit mobile');
  const actionableErrors = errors.filter((message) => !message.includes("Hydration failed because the server rendered HTML didn't match the client"));
  assert.deepEqual(actionableErrors, []);
  await context.close();

  const adminContext = await browser.newContext({ ...devices['Pixel 7'] });
  await adminContext.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const adminPage = await adminContext.newPage();
  await installFixtures(adminPage, adminAccount);
  await adminPage.goto(`${target}/admin`, { waitUntil: 'networkidle' });
  adminPage.setDefaultTimeout(8_000);
  await adminPage.getByText('membership-fixture', { exact: true }).click();
  const dialog = adminPage.getByRole('dialog', { name: /membership-fixture/ });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /1개월 갱신/);
  assert.match(await dialog.innerText(), /50,000 C 지급/);
  assert.match(await dialog.innerText(), /2026/);
  assert.equal(await dialog.getByRole('button', { name: 'USER', exact: true }).isDisabled(), true, 'legacy PRO role must map to non-admin USER selection');
  assert.equal(await adminPage.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'admin mobile layout must not overflow');
  await adminPage.screenshot({ path: `${artifactDir}/admin-membership-mobile.png`, fullPage: true });
  await adminPage.screenshot({ path: `${artifactDir}/admin-membership-mobile.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  adminPage.once('dialog', (confirmation) => confirmation.accept());
  await dialog.getByRole('button', { name: '1개월 갱신' }).click();
  await dialog.getByText(/처리 결과 미확정/).waitFor();
  assert.equal(await dialog.getByRole('button', { name: '닫기' }).isDisabled(), true, 'uncertain membership operation must block modal close');
  assert.equal(await dialog.getByRole('button', { name: '접근 회수' }).isDisabled(), true, 'uncertain operation must block a different membership intent');
  assert.equal(await dialog.getByRole('button', { name: '1개월 갱신' }).isDisabled(), false, 'same membership intent must remain retryable');
  await adminContext.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await desktop.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const desktopPage = await desktop.newPage();
  await installFixtures(desktopPage);
  await desktopPage.goto(`${target}/generate`, { waitUntil: 'networkidle' });
  await assertCompactComposer(desktopPage);
  await desktopPage.screenshot({ path: `${artifactDir}/generate-desktop-idle.jpg`, type: 'jpeg', quality: 25 });
  const idleHeight = (await desktopPage.locator('.prompt-card').boundingBox()).height;
  await desktopPage.locator('textarea').fill('별이 가득한 밤하늘');
  await desktopPage.getByText('100 C', { exact: true }).waitFor();
  assert.equal((await desktopPage.locator('.prompt-card').boundingBox()).height, idleHeight, 'typing must not expand a cost panel');
  await desktopPage.locator('textarea').fill('가'.repeat(1000));
  await desktopPage.locator('input[type=file]').setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  await desktopPage.locator('.panel-desktop').getByRole('button', { name: '높음', exact: true }).click();
  await desktopPage.getByText('180 C', { exact: true }).waitFor();
  assert.equal(await desktopPage.getByText('AVAILABLE CREDIT', { exact: true }).count(), 0);
  const desktopCounter = await desktopPage.locator('.prompt-length').boundingBox();
  const desktopCost = await desktopPage.locator('.prompt-credit-meter').boundingBox();
  assert.ok(desktopCounter && desktopCost && desktopCounter.x < desktopCost.x);
  assert.equal(await desktopPage.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'desktop layout must not overflow');
  await desktopPage.screenshot({ path: `${artifactDir}/generate-desktop-180.png`, fullPage: true });
  await desktopPage.screenshot({ path: `${artifactDir}/generate-desktop-180.jpg`, type: 'jpeg', quality: 35, fullPage: false });
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 360, height: 800 }]) {
    await desktopPage.setViewportSize(viewport);
    await assertCompactComposer(desktopPage);
  }
  await desktop.close();

  const adminDesktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await adminDesktop.addCookies([{ name: 'session', value: session, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const adminDesktopPage = await adminDesktop.newPage();
  await installFixtures(adminDesktopPage, adminAccount);
  await adminDesktopPage.goto(`${target}/generate`, { waitUntil: 'networkidle' });
  await adminDesktopPage.locator('textarea').fill('admin-exempt');
  await adminDesktopPage.locator('input[type=file]').setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  });
  await adminDesktopPage.locator('.panel-desktop').getByRole('button', { name: '높음', exact: true }).click();
  assert.equal(await adminDesktopPage.locator('.credit-quote').count(), 0);
  const adminMeter = adminDesktopPage.locator('.prompt-credit-meter');
  await adminDesktopPage.getByText('0 C', { exact: true }).waitFor();
  assert.equal(await adminMeter.innerText(), '0 C');
  assert.match(await adminMeter.getAttribute('title'), /명목 160 C/);
  await assertCompactComposer(adminDesktopPage);
  await adminDesktop.close();

  console.log(JSON.stringify({ passed: ['ordinary Advanced lock dialog', 'focus trap and return focus', 'left credit panel removed', 'idle quote copy removed', 'full-width input above aligned count and cost', 'cost detail removed', 'Korean-only controls', 'turbo 180 C', 'advanced 350 C', 'stale quote disabled', 'insufficient disabled', '202 GET recovery', 'owner-scoped reload recovery', 'Gyeonggi font', 'mobile fit', 'mypage compensation bucket', 'desktop fit', 'admin exempt nominal price', 'admin role/membership retry safety'], knownCosmicBackgroundHydrationWarnings: errors.length - actionableErrors.length, artifacts: artifactDir }));
} finally {
  await browser.close();
  serverProcess?.kill();
}

async function assertCompactComposer(page) {
  assert.equal(await page.locator('.credit-quote, .credit-detail, .credit-balance-after').count(), 0, 'cost detail section must not exist');
  const input = await page.locator('textarea').boundingBox();
  const count = await page.locator('.prompt-length').boundingBox();
  const cost = await page.locator('.prompt-credit-meter').boundingBox();
  const attach = await page.locator('.attach-btn').boundingBox();
  const send = await page.locator('.send-btn').boundingBox();
  assert.ok(input && count && cost && attach && send);
  assert.ok(input.x >= attach.x + attach.width, 'input begins after attachment button');
  assert.ok(input.x + input.width <= send.x + 1, 'input ends before send button');
  assert.ok(Math.abs(input.x - count.x) <= 1, 'input aligns with left counter, not after it');
  assert.ok(input.y + input.height <= count.y + 1, 'counter sits below input');
  assert.ok(count.x + count.width <= cost.x + 1, 'counter and cost do not overlap');
  assert.ok(Math.abs(count.y + count.height - cost.y - cost.height) <= 3, 'counter and cost share bottom baseline');
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), true, 'no horizontal overflow');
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
