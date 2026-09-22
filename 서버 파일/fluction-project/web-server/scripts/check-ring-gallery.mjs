import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(process.argv[2] || 'http://127.0.0.1:3102/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.orbit-stage')?.style.getPropertyValue('--card-width'));
  for (const [width, height] of [[1920,900], [1366,768], [1280,720], [390,844], [375,667]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#gallery').evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.waitForTimeout(500);
    const layout = await page.evaluate(() => {
      const section = document.querySelector('#gallery').getBoundingClientRect();
      const dots = document.querySelector('.orbit-dots').getBoundingClientRect();
      const all = [...document.querySelectorAll('.orbit-slide')].map(el => ({
        index: Number(el.dataset.index), front: el.dataset.front === 'true',
        rect: el.getBoundingClientRect().toJSON(), blur: getComputedStyle(el).filter,
      }));
      const front = all.filter(el => el.front).sort((a,b) => a.rect.x - b.rect.x);
      const stage = document.querySelector('.orbit-stage').getBoundingClientRect();
      return { section: section.toJSON(), stage: stage.toJSON(), dots: dots.toJSON(), all, front, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert.deepEqual(layout.front.map(el => el.index), [5,0,1]);
    assert.ok(layout.front[1].rect.width > layout.front[0].rect.width * 1.2);
    assert.ok(layout.all.filter(el => !el.front).every(el => el.blur !== 'blur(0px)' && el.blur !== 'none'));
    assert.ok(layout.front.every(el => el.blur === 'blur(0px)'));
    assert.ok(layout.section.top >= 70 && layout.section.bottom <= height + 2, JSON.stringify(layout.section));
    assert.ok(Math.abs(layout.dots.x + layout.dots.width / 2 - width / 2) < 2);
    assert.equal(layout.overflow, false);
    const oldSizes = { 1920: 366.1875, 1366: 253.3125, 1280: 220.6875, 390: 249.59375, 375: 198.40625 };
    if (width > 640) {
      assert.ok(layout.front[1].rect.width >= oldSizes[width] * 1.3, 'Desktop images must be visibly larger');
      for (const image of layout.all) {
        assert.ok(image.rect.top >= layout.stage.top - 1 && image.rect.bottom <= layout.stage.bottom + 1, 'Rotating images must fit the stage');
      }
    } else {
      assert.ok(Math.abs(layout.front[1].rect.width - oldSizes[width]) < 2, 'Keep the approved mobile image size');
    }
    assert.equal(await page.getByText('이미지를 눌러 프롬프트를 살펴보세요').count(), 0);
    await page.screenshot({ path: 'C:/Users/hajin/AppData/Local/Temp/fluction-ring-' + width + '.png' });
    console.log('PASS layout', width, height, { card: layout.front[1].rect.width, section: layout.section.height });
  }
  await page.getByRole('button', { name: '갤러리 이전 이미지', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.is-active')?.getAttribute('data-index') === '5');
  await page.getByRole('button', { name: '갤러리 다음 이미지', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.is-active')?.getAttribute('data-index') === '0');
  console.log('PASS previous wrap and next wrap');
  await page.locator('.is-active .orbit-card').click();
  await page.getByRole('dialog').waitFor();
  await page.waitForFunction(() => document.querySelector('.home-modal-image-bay img')?.complete);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#gallery-modal-title')?.textContent === '빛을 삼키는 블랙홀');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  console.log('PASS popup and keyboard');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => !document.querySelector('.orbit-pause')?.disabled);
  // Move keyboard focus outside the picture stage and mouse outside the carousel.
  await page.getByRole('button', { name: '자동 넘김 일시정지' }).click();
  await page.getByRole('button', { name: '별이 태어나는 성운 선택', exact: true }).click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: '자동 넘김 재개' }).click();
  await page.mouse.move(1, 1);
  await page.waitForFunction(() => document.querySelector('.is-active')?.getAttribute('data-index') === '0');
  await page.waitForTimeout(800);
  console.log('PASS animated automatic 6-to-1 rotation');
  await page.getByRole('button', { name: '자동 넘김 일시정지' }).click();
  const center = await page.locator('.is-active').boundingBox();
  await page.mouse.move(center.x + center.width * .7, center.y + center.height * .5);
  await page.mouse.down();
  await page.mouse.move(center.x + center.width * .2, center.y + center.height * .5, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.is-active')?.getAttribute('data-index') === '1');
  assert.equal(await page.getByRole('dialog').count(), 0);
  console.log('PASS swipe without accidental popup');
  console.log(JSON.stringify({ errors }));
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
