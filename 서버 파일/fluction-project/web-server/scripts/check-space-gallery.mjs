import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(process.argv[2] || 'http://127.0.0.1:3101', { waitUntil: 'domcontentloaded' });
  const gallery = page.locator('.orbit-gallery');
  await gallery.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('.orbit-card').length === 6);
  await page.mouse.move(10, 10);
  console.log('AUTOPLAY_START', await page.evaluate(() => ({
    count: document.querySelector('.orbit-count')?.textContent,
    disabled: document.querySelector('.orbit-controls button[aria-pressed]')?.disabled,
    rect: document.querySelector('.orbit-gallery')?.getBoundingClientRect().toJSON(),
    hidden: document.hidden,
    focus: document.activeElement?.tagName,
  })));
  await page.waitForFunction(() => document.querySelector('.orbit-count')?.textContent?.includes('02'), { timeout: 15000 });
  console.log('PASS automatic advance');
  await page.getByRole('button', { name: '자동 넘김 일시정지' }).click();
  const beforePause = await page.locator('.orbit-count').innerText();
  await page.waitForTimeout(5000);
  assert.equal(await page.locator('.orbit-count').innerText(), beforePause);
  console.log('PASS pause');
  await page.getByRole('button', { name: '갤러리 다음 이미지' }).click();
  await page.waitForFunction(() => document.querySelector('.orbit-count')?.textContent?.includes('03'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/fluction-gallery-desktop.png' });
  await page.locator('.orbit-card').nth(2).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForFunction(() => { const img = document.querySelector('.home-modal-image-bay img'); return img?.complete && img.naturalWidth > 0; });
  assert.equal(await page.locator('#gallery-modal-title').innerText(), '별을 감싸는 다이슨 스피어');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#gallery-modal-title').innerText(), '고리 행성의 새벽');
  await page.waitForFunction(() => { const img = document.querySelector('.home-modal-image-bay img'); return img?.complete && img.naturalWidth > 0 && img.getAttribute('src').includes('ringed-planet'); });
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.getByRole('button', { name: '다음 이미지', exact: true }).evaluate((el) => el === document.activeElement), true);
  await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/fluction-gallery-modal.png' });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.orbit-card').nth(2).evaluate((el) => el === document.activeElement), true);
  console.log('PASS popup, keyboard navigation, escape, focus return');
  await page.setViewportSize({ width: 390, height: 844 });
  await gallery.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: '별빛이 흐르는 나선은하로 이동' }).click();
  await page.waitForFunction(() => document.querySelector('.orbit-count')?.textContent?.includes('05'));
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/fluction-gallery-mobile.png' });
  console.log('PASS mobile width and dot navigation');
  await page.getByRole('button', { name: '별이 태어나는 성운로 이동' }).click();
  await page.waitForFunction(() => document.querySelector('.orbit-count')?.textContent?.includes('06'));
  await page.getByRole('button', { name: '자동 넘김 재개' }).click();
  await page.mouse.move(1, 1);
  await page.waitForFunction(() => document.querySelector('.orbit-count')?.textContent?.includes('01'));
  console.log('PASS last-to-first automatic rotation');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('.orbit-controls button[aria-pressed]')?.disabled);
  assert.equal(await page.getByRole('button', { name: /자동 넘김 (재개|일시정지)/ }).isDisabled(), true);
  console.log('PASS reduced motion');
  const images = await page.locator('.orbit-card img').evaluateAll((imgs) => imgs.map((img) => ({ src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0 })));
  console.log(JSON.stringify({ errors, images }));
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
