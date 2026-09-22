import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(process.argv[2] || '../benchmark-artifacts/flux2-turbo-20260908');
const primary = JSON.parse(await fs.readFile(path.join(root, 't2i', 'results.json'), 'utf8'));
const edit = JSON.parse(await fs.readFile(path.join(root, 'edit', 'results.json'), 'utf8'));
const gpu1 = JSON.parse(await fs.readFile(path.join(root, 'gpu1', 'results.json'), 'utf8'));
const cases = primary.results.filter((row) => !row.warmup && row.profile === 'base-dev').map((row) => row.case);

function svgLabel(text, width, height) {
  const safe = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111827"/><text x="12" y="22" fill="#f9fafb" font-family="Arial,sans-serif" font-size="17">${safe}</text></svg>`);
}

async function cell(imagePath, label) {
  const image = await sharp(imagePath).resize(460, 280, { fit: 'contain', background: '#0b0f19' }).png().toBuffer();
  return sharp({ create: { width: 460, height: 312, channels: 3, background: '#0b0f19' } })
    .composite([{ input: svgLabel(label, 460, 32), top: 0, left: 0 }, { input: image, top: 32, left: 0 }])
    .png().toBuffer();
}

const composites = [];
for (let index = 0; index < cases.length; index += 1) {
  const name = cases[index];
  const base = primary.results.find((row) => !row.warmup && row.profile === 'base-dev' && row.case === name);
  const turbo = primary.results.find((row) => !row.warmup && row.profile === 'turbo' && row.case === name);
  composites.push({ input: await cell(path.join(root, 't2i', path.basename(base.local_path)), `${name} · base 28 · ${base.comfy_execution_seconds}s`), left: 16, top: 42 + index * 320 });
  composites.push({ input: await cell(path.join(root, 't2i', path.basename(turbo.local_path)), `${name} · Turbo 8 · ${turbo.comfy_execution_seconds}s`), left: 492, top: 42 + index * 320 });
}
await sharp({ create: { width: 968, height: 54 + cases.length * 320, channels: 3, background: '#030712' } })
  .composite([{ input: svgLabel('FLUX.2-dev: base 28-step (left) / Turbo 8-step (right)', 968, 34), left: 0, top: 0 }, ...composites])
  .png().toFile(path.join(root, 't2i-contact-sheet.png'));

const baseEdit = edit.results.find((row) => row.profile === 'base-dev');
const turboEdit = edit.results.find((row) => row.profile === 'turbo');
await sharp({ create: { width: 968, height: 360, channels: 3, background: '#030712' } })
  .composite([
    { input: svgLabel('Reference edit: base 28-step (left) / Turbo 8-step (right)', 968, 34), left: 0, top: 0 },
    { input: await cell(path.join(root, 'edit', path.basename(baseEdit.local_path)), `base edit · ${baseEdit.comfy_execution_seconds}s`), left: 16, top: 42 },
    { input: await cell(path.join(root, 'edit', path.basename(turboEdit.local_path)), `Turbo edit · ${turboEdit.comfy_execution_seconds}s`), left: 492, top: 42 },
  ]).png().toFile(path.join(root, 'edit-contact-sheet.png'));

const baseSummary = primary.summary['base-dev'];
const turboSummary = primary.summary.turbo;
const reduction = ((1 - turboSummary.mean_seconds / baseSummary.mean_seconds) * 100).toFixed(1);
const measured = (profile) => primary.results.filter((row) => !row.warmup && row.profile === profile);
const meanImageTime = (profile) => measured(profile).reduce((sum, row) => sum + row.submit_to_image_seconds, 0) / measured(profile).length;
const baseImageMean = meanImageTime('base-dev');
const turboImageMean = meanImageTime('turbo');
const rows = cases.map((name) => {
  const base = primary.results.find((row) => !row.warmup && row.profile === 'base-dev' && row.case === name);
  const turbo = primary.results.find((row) => !row.warmup && row.profile === 'turbo' && row.case === name);
  return `| ${name} | ${base.width}×${base.height} | ${base.seed} | ${base.comfy_execution_seconds.toFixed(3)} | ${turbo.comfy_execution_seconds.toFixed(3)} | [base](t2i/${path.basename(base.local_path)}) | [Turbo](t2i/${path.basename(turbo.local_path)}) |`;
}).join('\n');
const gpu1Result = gpu1.results.find((row) => !row.warmup);
const report = `# FLUX.2-dev Turbo validation — 2026-09-08

## 핵심 요약

동일한 GPU0에서 10개 프롬프트를 비교한 결과, Comfy 실행 평균은 base 28-step **${baseSummary.mean_seconds.toFixed(3)}초**에서 Turbo 8-step **${turboSummary.mean_seconds.toFixed(3)}초**로 줄었고, 이미지 바이트 수신·PNG 검증까지의 평균은 **${baseImageMean.toFixed(3)}초 → ${turboImageMean.toFixed(3)}초**였다. 두 GPU 모두 Turbo 생성에 성공했다. 다만 손 개수, 부가 텍스트, 임의 라벨에서 품질 열화가 관찰되어 보편적인 품질 동등성은 주장하지 않는다. 이 수치는 워밍업을 분리한 10개 표본의 direct-GPU 결과이며 인증·검열·쿼터·공용 네트워크·브라우저 시간을 포함한 웹 전체 지연시간이 아니다.

## Outcome

The official fal ComfyUI Turbo profile ran successfully on both RTX 5090 workers using the existing FLUX.2-dev FP8-mixed model and BF16 text encoder. The primary same-GPU T2I benchmark reduced mean Comfy execution time from **${baseSummary.mean_seconds.toFixed(3)}s** at base 28 steps to **${turboSummary.mean_seconds.toFixed(3)}s** at Turbo 8 steps (**${reduction}% less execution time**). This is direct-GPU timing, not public web end-to-end latency.

Quality is mixed rather than universally equivalent. Seven cases broadly preserved useful detail (space, hanok, people, spatial, Korean portrait, library, nature). In the hands case, Turbo rendered four hands although two were requested; in the text case, the main word ORBIT was correct but Turbo added garbled secondary text; in the product case, Turbo added an unspecified label. The deployment therefore keeps a one-variable \`FLUX2_PROFILE=base-dev\` rollback path and retains the official Comfy configuration instead of tuning around this small sample.

![Ten paired outputs](t2i-contact-sheet.png)

## Primary T2I results

Excluded warmups: base ${primary.results.find((row) => row.warmup && row.profile === 'base-dev').comfy_execution_seconds.toFixed(3)}s; Turbo ${primary.results.find((row) => row.warmup && row.profile === 'turbo').comfy_execution_seconds.toFixed(3)}s.

| Case | Size | Seed | Base Comfy s | Turbo Comfy s | Base | Turbo |
|---|---:|---:|---:|---:|---|---|
${rows}

Summary (n=10): base mean ${baseSummary.mean_seconds.toFixed(3)}s, median ${baseSummary.median_seconds.toFixed(3)}s, max ${baseSummary.max_seconds.toFixed(3)}s; Turbo mean ${turboSummary.mean_seconds.toFixed(3)}s, median ${turboSummary.median_seconds.toFixed(3)}s, max ${turboSummary.max_seconds.toFixed(3)}s. No p95 is claimed from ten cases.

Mean submit-to-image-received time was ${baseImageMean.toFixed(3)}s for base and ${turboImageMean.toFixed(3)}s for Turbo. This includes direct submission, Comfy completion polling, full image download, and PNG validation, but still excludes the public web path.

## Reference-image edit

Base edit: ${baseEdit.comfy_execution_seconds.toFixed(3)}s; Turbo edit: ${turboEdit.comfy_execution_seconds.toFixed(3)}s. Both produced valid 1280×720 PNGs through the production ReferenceLatent graph.

![Edit pair](edit-contact-sheet.png)

- [Base edit](edit/${path.basename(baseEdit.local_path)})
- [Turbo edit](edit/${path.basename(turboEdit.local_path)})

## Second worker and high resolution

GPU1 executed a Turbo warmup (${gpu1.results.find((row) => row.warmup).comfy_execution_seconds.toFixed(3)}s) and a 1280×1280 Turbo image (${gpu1Result.comfy_execution_seconds.toFixed(3)}s). [Open GPU1 high-resolution output](gpu1/${path.basename(gpu1Result.local_path)}).

## Method and limits

- Paired cases used the same prompt, seed, dimensions, base precision, BF16 text encoder, guidance 4, Flux2Scheduler, and Euler sampler. Base used 28 steps; Turbo used 8 steps plus the official model-only LoRA at strength 1.
- The order was one excluded base warmup, ten base jobs, one excluded Turbo warmup, then ten Turbo jobs on GPU0. Profiles were not alternated.
- Each job was submitted only when the load balancer and selected Comfy queue were idle. Timers record submit-to-completion, submit-to-image-received, and Comfy execution separately in the JSON files.
- These direct-GPU runs exclude authentication, moderation, quota, browser rendering, and public-network latency. They are not production end-to-end measurements.
- Filtered service logs for the two-hour benchmark window contained no LoRA mismatch, OOM, CUDA error, traceback, or generic error matches (GPU0: 199 readable lines; GPU1: 16).

## Production deployment

- Guarded cutover result: \`DEPLOYMENT_OK\`. Live BUILD_ID: \`jUyju0mJ3gehBfY4x4n1U\`; rollback backup: \`/home/ubuntu/limbus-flux2-turbo-backup-20260908\`; \`nextjs\` is active.
- The public [generation config](https://web-server.tail3bc5b7.ts.net/api/generate/config) returned HTTP 200 with \`Cache-Control: no-store\` and Turbo default/min/max 8 with fixed steps. An unauthenticated negative generation POST returned 401 before profile work, moderation, or quota acquisition.
- The production \`FLUX2_PROFILE\` environment entry and DB/quota data were not changed. Runtime defaults to Turbo. Quick model rollback requires setting \`FLUX2_PROFILE=base-dev\` in \`/etc/fluction/web.env\` and restarting only \`nextjs\`; the full deployment rollback script restores the backed-up source and \`.next\` and also restarts \`nextjs\`.
- Final queues were empty: load balancer queued/running 0/0, GPU0 running/pending 0/0, GPU1 running/pending 0/0.
- Build, profile graph tests, TypeScript, staged config/API route smoke, public config, and page HTTP checks passed. An authenticated browser DOM/mobile display check could not be completed because the browser automation helper failed, so no authenticated UI runtime claim is made. Query/history stale-step normalization remains covered by reviewed client logic rather than a live authenticated browser run.

Raw data: [T2I JSON](t2i/results.json), [edit JSON](edit/results.json), [GPU1 JSON](gpu1/results.json), [initial smoke JSON](smoke/results.json).
`;
await fs.writeFile(path.join(root, 'REPORT.md'), report, 'utf8');
console.log(`REPORT_OK root=${root}`);
