import assert from 'node:assert/strict';
import test from 'node:test';
import sharp, { assertRasterSignature } from './image-decoder';
import { buildPayload, applyWatermark, extractStego } from './watermark';
test('MIME-spoofed SVG is rejected before decoding and SVG loading is blocked',async()=>{
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>');
  assert.throws(()=>assertRasterSignature(svg)); await assert.rejects(sharp(svg).metadata());
});
test('PNG JPEG WebP signatures pass; unsupported formats do not',async()=>{
  for(const format of ['png','jpeg','webp'] as const) {
    const image=await sharp({create:{width:8,height:8,channels:3,background:'#ffffff'}}).toFormat(format).toBuffer();
    assert.doesNotThrow(()=>assertRasterSignature(image));
  }
  assert.throws(()=>assertRasterSignature(Buffer.from('GIF89a')));
});
test('watermark works with SVG blocked and repeated downloads retain the timestamp and bytes',async()=>{
  const source=await sharp({create:{width:256,height:256,channels:3,background:'#112233'}}).png().toBuffer();
  const created=new Date('2026-10-08T00:00:00.000Z');
  const first=await applyWatermark(source,buildPayload('fixture-user','fixture-prompt',created));
  await new Promise(resolve=>setTimeout(resolve,20));
  const second=await applyWatermark(source,buildPayload('fixture-user','fixture-prompt',created));
  assert.ok(first.equals(second)); assert.ok(!first.equals(source));
  assert.equal(JSON.parse((await extractStego(first))!).generated_at,created.toISOString());
});
