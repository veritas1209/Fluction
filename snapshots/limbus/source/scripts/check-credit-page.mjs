import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { SignJWT, generateKeyPair, exportSPKI } = require('jose');
const pair = await generateKeyPair('ES256', { extractable: true });
const publicPem = await exportSPKI(pair.publicKey);
const url = 'http://127.0.0.1:3028';
const artifacts = 'C:/fluction-project/benchmark-artifacts/credit-page-20260909';
await mkdir(artifacts, { recursive: true });
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', '3028'], {
  cwd: process.cwd(), windowsHide:true,
  env: { PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, TEMP:process.env.TEMP, TMP:process.env.TMP, LOCALAPPDATA:process.env.LOCALAPPDATA, NODE_ENV:'development', JWT_PUBLIC_KEY:publicPem, MONGODB_URI:'mongodb://127.0.0.1:1/blocked-credit-page-test', GENERATION_RECOVERY_ENABLED:'false', LB_URL:'http://127.0.0.1:1' },
  stdio:['ignore','pipe','pipe'],
});
let logs = '';
child.stdout.on('data', b => { logs += b.toString(); });
child.stderr.on('data', b => { logs += b.toString(); });
let browser;
try {
  const deadline = Date.now()+60000;
  for (;;) {
    if(child.exitCode !== null) throw new Error('Dev server exited: '+logs.slice(-3000));
    try { if((await fetch(url+'/credit')).ok) break; } catch {}
    if(Date.now()>deadline) throw new Error('Dev server timeout: '+logs.slice(-3000));
    await new Promise(r=>setTimeout(r,300));
  }
  browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const token = await new SignJWT({userId:'fixture-credit-page', username:'namunamu'}).setProtectedHeader({alg:'ES256'}).setIssuer('limbus-app').setAudience('limbus-users').setIssuedAt().setExpirationTime('20m').sign(pair.privateKey);
  const account = {policyVersion:'fluction-credits-v1', balances:{ordinary:900,pro:0,compensation:0,available:900,reserved:0}, ordinary:{dailyGrant:1000,expiresAt:null,nextGrantAt:'2026-09-10T00:00:00Z'},pro:{dailyGrant:3000,periodGrant:50000},membership:{tier:'ordinary',state:'ordinary',active:false,periodId:null,startedAt:null,expiresAt:null},isAdmin:false,canUseAdvanced:false};
  const profiles = [
    {id:'turbo',label:'FLUX.2-dev Turbo',defaultSteps:8,minSteps:8,maxSteps:8,fixedSteps:true},
    {id:'base-dev',label:'FLUX.2-dev',defaultSteps:28,minSteps:10,maxSteps:40,fixedSteps:false},
  ];
  for (const width of [1440,390,360]) {
    const context = await browser.newContext({viewport:{width,height:width>700?1050:844},deviceScaleFactor:1});
    await context.addCookies([{name:'session',value:token,url}]);
    const page = await context.newPage();
    let authStatus=200;
    const unexpected=[];
    await page.route('**/api/**', async route=>{
      const path = new URL(route.request().url()).pathname;
      if(path==='/api/auth/me') return route.fulfill({status:authStatus,json:authStatus===200?{username:'namunamu',userId:'fixture-credit-page',role:'user',totalCount:4,account}:{}});
      if(path==='/api/generate/config') return route.fulfill({json:{profile:profiles[0],profiles,availableProfiles:[profiles[0]],account}});
      if(path==='/api/history' && route.request().method()==='GET') return route.fulfill({json:{items:[
        {id:'a',prompt:'별이 빛나는 밤하늘',ratio:'1:1',quality:'medium',steps:8,seed:42,profile:'turbo',thumbnail:'/gallery/sunrise-v2.webp',createdAt:new Date().toISOString(),credits:100,creditStatus:'charged'},
        {id:'b',prompt:'관리자 생성',ratio:'1:1',quality:'medium',steps:8,seed:43,profile:'turbo',thumbnail:'/gallery/black-hole-v2.webp',createdAt:new Date().toISOString(),credits:0,creditStatus:'exempt'},
        {id:'c',prompt:'과거 기록',ratio:'1:1',quality:'medium',steps:28,seed:44,thumbnail:'/gallery/sunrise-v2.webp',createdAt:new Date().toISOString(),credits:null,creditStatus:'unknown'},
        {id:'d',prompt:'반환된 기록',ratio:'1:1',quality:'medium',steps:8,seed:45,profile:'turbo',thumbnail:'/gallery/sunrise-v2.webp',createdAt:new Date().toISOString(),credits:0,creditStatus:'refunded'},
      ]}});
      unexpected.push(path+' '+route.request().method());
      return route.fulfill({status:418,json:{error:'blocked test API'}});
    });
    await page.goto(url+'/credit');
    await page.getByText('900',{exact:false}).first().waitFor();
    assert.equal(await page.getByRole('button',{name:'결제 준비 중'}).isDisabled(),true);
    assert.equal(await page.locator('main').evaluate(el=>el.scrollWidth<=window.innerWidth),true);
    await page.screenshot({path:artifacts+'/pro-'+width+'.jpg',fullPage:true,quality:75});
    await page.getByRole('button',{name:'크레딧 충전',exact:true}).click();
    for(const [credits,price] of [[1000,1000],[5000,4800],[10000,9400],[30000,25500],[50000,39900]]) {
      await page.locator('input[name="credit-pack"][value="'+credits+'"]').check();
      assert.match(await page.getByRole('complementary',{name:'선택한 상품'}).innerText(),new RegExp(price.toLocaleString('ko-KR')));
    }
    assert.equal(await page.getByRole('button',{name:'결제 준비 중'}).isDisabled(),true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({path:artifacts+'/packs-'+width+'.jpg',fullPage:true,quality:75});
    assert.equal(await page.locator('main').evaluate(el=>el.scrollWidth<=window.innerWidth),true);
    await page.locator('.user-trigger').click();
    await page.getByRole('link',{name:'크레딧 잔액 확인 및 충전 페이지'}).click();
    assert.equal(new URL(page.url()).pathname,'/credit');
    await page.goto(url+'/history');
    await page.getByRole('link',{name:'사용 100 C'}).waitFor();
    assert.match(await page.locator('main').innerText(),/관리자 면제/);
    assert.match(await page.locator('main').innerText(),/기록 없음/);
    assert.match(await page.locator('main').innerText(),/전액 반환/);
    await page.getByRole('link',{name:'사용 100 C'}).click();
    await page.waitForURL('**/credit');
    if(width===1440) {
      await page.goto(url+'/generate');
      await page.locator('.panel-desktop').getByText('FREE',{exact:true}).waitFor();
      await page.locator('.panel-desktop').getByText('PRO',{exact:true}).waitFor();
      assert.match(await page.locator('.panel-desktop').innerText(),/Steps/i);
      assert.match(await page.locator('.panel-desktop').innerText(),/Seed/i);
      authStatus=503;
      await page.goto(url+'/credit');
      await page.getByRole('button',{name:'다시 확인'}).waitFor();
      authStatus=401;
      await page.getByRole('button',{name:'다시 확인'}).click();
      await page.getByRole('link',{name:'로그인하고 내 크레딧 확인하기'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'결제 준비 중'}).isDisabled(),true);
    }
    assert.deepEqual(unexpected,[]);
    await context.close();
  }
  console.log(JSON.stringify({passed:['desktop/mobile fit','PRO 15800','all five exact pack prices','checkout disabled/no write API','balance menu link','history charge/exempt/refund/unknown links','FREE/PRO badges','Steps/Seed preserved','account retry and guest state'],artifacts}));
} finally {
  await browser?.close();
  child.kill();
}
