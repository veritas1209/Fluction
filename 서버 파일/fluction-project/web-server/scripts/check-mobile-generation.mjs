import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = 'https://web-server.tail3bc5b7.ts.net';
const target = process.argv[2] || server;
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const auth = await browser.newContext();
  const login = await auth.request.post(server + '/api/auth/login', { data: { username: 'admin', password: process.env.FLUCTION_TEST_PASSWORD } });
  assert.equal(login.status(), 200);
  const state = await auth.storageState();
  for (const [name, options] of [
    ['android', devices['Pixel 7']],
    ['small-mobile', devices['Galaxy S9+']],
    ['desktop', { viewport: { width: 1440, height: 900 } }],
  ]) {
    const context = await browser.newContext({ ...options, storageState: state });
    if (new URL(target).hostname !== new URL(server).hostname) {
      await context.addCookies(state.cookies.map(cookie => ({ ...cookie, domain: new URL(target).hostname, secure: false })));
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message.slice(0,300)));
    let release;
    let outcome = 'success';
    let calls = 0;
    await page.route('**/api/history', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.route('**/api/generate', async route => {
      calls++;
      await new Promise(resolve => { release = resolve; });
      await route.fulfill({
        status: outcome === 'success' ? 200 : 503, contentType: 'application/json',
        body: JSON.stringify(outcome === 'success' ? { images: ['/gallery/sunrise-v2.webp'] } : { error: '테스트 생성 실패' }),
      });
    });
    await page.goto(target + '/generate?ratio=16:9', { waitUntil: 'networkidle' });
    await page.locator('textarea').fill('모바일 생성 대기 UI 회귀 테스트');
    await page.getByRole('button', { name: '이미지 생성', exact: true }).click();
    await page.getByRole('status').waitFor();
    await page.waitForTimeout(500);
    await page.locator('.result-box').evaluate(el => { window.__stableOutput = el; });
    const shadows = new Set();
    const pixels = new Set();
    for (let i = 0; i < 12; i++) {
      const sample = await page.locator('.result-box').evaluate(el => {
        const css = getComputedStyle(el);
        return { shadow: css.boxShadow, animation: css.animationName, backdrop: css.backdropFilter,
          sameNode: window.__stableOutput === el, busy: el.getAttribute('aria-busy'),
          dotAnimation: getComputedStyle(el.querySelector('.dot')).animationName };
      });
      assert.equal(sample.sameNode, true);
      assert.equal(sample.busy, 'true');
      shadows.add(sample.shadow);
      if (name !== 'desktop') {
        assert.equal(sample.animation, 'none');
        assert.equal(sample.backdrop, 'none');
        assert.equal(sample.dotAnimation, 'none');
        const rect = await page.locator('.result-box').boundingBox();
        const shot = await page.screenshot({ path: `C:/Users/hajin/AppData/Local/Temp/pending-${name}-${i}.png`, clip: { x: rect.x + 24, y: rect.y + 24, width: rect.width - 48, height: rect.height - 48 } });
        const hash = createHash('sha256').update(shot).digest('hex');
        if (!pixels.has(hash)) console.log(JSON.stringify({ name, sample: i, rect, hash, fonts: await page.evaluate(() => document.fonts.status) }));
        pixels.add(hash);
      } else assert.equal(sample.animation, 'resultBoxPulse');
      await page.waitForTimeout(180);
    }
    if (name !== 'desktop') {
      assert.equal(shadows.size, 1);
      assert.equal(pixels.size, 1, 'Mobile pending panel must remain pixel-stable');
    }
    await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/generating-fixed-' + name + '.png' });
    release();
    await page.locator('.result-box-result').waitFor();
    await page.waitForFunction(() => { const image = document.querySelector('.result-box-result img'); return image?.complete && image.naturalWidth > 0; });
    assert.equal(await page.locator('.result-box').getAttribute('aria-busy'), 'false');
    outcome = 'failure';
    await page.getByRole('button', { name: '이미지 생성', exact: true }).click();
    await page.getByRole('status').waitFor();
    await page.waitForTimeout(300);
    release();
    const errorPanel = page.getByRole('alert').filter({ hasText: '테스트 생성 실패' });
    await errorPanel.waitFor();
    assert.equal(await errorPanel.innerText(), '테스트 생성 실패');
    assert.equal(await page.getByRole('button', { name: '이미지 생성', exact: true }).isEnabled(), true);
    assert.equal(calls, 2);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ name, shadowVariants: shadows.size, pixelVariants: pixels.size, passed: ['stable pending', 'successful image', 'failure recovery', 'one request per click'] }));
    await context.close();
  }
  await auth.close();
} finally { await browser.close(); }
