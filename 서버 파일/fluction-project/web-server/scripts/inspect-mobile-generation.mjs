import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const server = 'https://web-server.tail3bc5b7.ts.net';
  const login = await context.request.post(server + '/api/auth/login', { data: { username: 'admin', password: process.env.FLUCTION_TEST_PASSWORD } });
  if (!login.ok()) throw new Error('Login failed: ' + login.status());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0,400)));
  let requests = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/generate', async route => {
    requests++;
    await gate;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'UI 진단용 응답' }) });
  });
  await page.goto(server + '/generate', { waitUntil: 'networkidle' });
  await page.locator('textarea').fill('모바일 대기 화면 렌더링 테스트');
  const before = await page.locator('.result-box').evaluate(el => {
    window.__outputBox = el;
    window.__outputRemounts = 0;
    const observer = new MutationObserver(() => { if (document.querySelector('.result-box') !== window.__outputBox) window.__outputRemounts++; });
    observer.observe(el.parentElement, { subtree: true, childList: true });
    return { width: el.clientWidth, height: el.clientHeight };
  });
  await page.getByRole('button', { name: '이미지 생성', exact: true }).click();
  await page.locator('.result-box-generating').waitFor();
  const samples = [];
  for (let i = 0; i < 20; i++) {
    samples.push(await page.locator('.result-box').evaluate(el => {
      const css = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        animation: css.animationName, shadow: css.boxShadow, backdrop: css.backdropFilter,
        clip: css.clipPath, willChange: css.willChange, width: rect.width, height: rect.height,
        visible: css.visibility, opacity: css.opacity, sameNode: el === window.__outputBox,
        text: el.textContent?.includes('GENERATING'),
      };
    }));
    if ([0,8,16].includes(i)) await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/mobile-generating-before-' + i + '.png' });
    await page.waitForTimeout(150);
  }
  console.log(JSON.stringify({
    before, requests, errors,
    remounts: await page.evaluate(() => window.__outputRemounts),
    sample: samples[0], uniqueShadows: new Set(samples.map(s=>s.shadow)).size,
    nodeStable: samples.every(s=>s.sameNode), sizesStable: samples.every(s=>s.width===samples[0].width && s.height===samples[0].height),
  }));
  release();
  await page.locator('.result-box-generating').waitFor({ state: 'detached' });
} finally { await browser.close(); }
