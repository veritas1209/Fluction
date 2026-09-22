import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.AUTH_RECOVERY_PREVIEW_URL || 'http://100.111.72.3:3102';
const executablePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ headless: true, executablePath });

try {
  for (const [name, options] of [
    ['desktop', { viewport: { width: 1440, height: 1000 } }],
    ['mobile', { ...devices['Pixel 7'] }],
  ]) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.goto(`${base}/recover?mode=password`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '계정 복구' }).waitFor();
    const box = await page.locator('main section').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box && viewport);
    assert.ok(box.x >= 0 && box.x + box.width <= viewport.width + 1, `${name} recovery console overflows horizontally`);
    assert.equal(await page.getByRole('tab', { name: '비밀번호 재설정' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: '아이디 찾기' }).click();
    assert.equal(await page.getByRole('button', { name: '아이디 안내 받기' }).isVisible(), true);
    await page.screenshot({ path: `C:/Temp/auth-recovery-${name}-verified.png`, fullPage: true });
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  assert.equal(await page.getByRole('link', { name: '아이디 찾기' }).getAttribute('href'), '/recover?mode=id');
  assert.equal(await page.getByRole('link', { name: '비밀번호 재설정' }).getAttribute('href'), '/recover?mode=password');
  await page.goto(`${base}/register`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('input[type="email"]').getAttribute('required'), '');
  const invalid = await page.request.post(`${base}/api/auth/recovery/request`, { data: { purpose: 'invalid', email: 'x@gmail.com' } });
  assert.equal(invalid.status(), 400);
  await context.close();
  console.log(JSON.stringify({ passed: ['desktop fit', 'mobile fit', 'mode switching', 'login recovery links', 'required signup email', 'invalid recovery request rejected'] }));
} finally {
  await browser.close();
}
