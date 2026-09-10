import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import test from 'node:test';

test('standalone recovery worker remains alive for repeated loopback ticks', async () => {
  let calls = 0;
  let resolveSecond;
  const secondCall = new Promise((resolve) => { resolveSecond = resolve; });
  const server = http.createServer((req, res) => {
    calls += 1;
    assert.equal(req.method, 'POST');
    assert.match(req.url || '', /^\/api\/internal\/generation-recovery\?limit=2$/);
    assert.equal(req.headers.authorization, 'Bearer test-only-recovery-token-1234567890');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ inspected: 0, unchanged: 0 }));
    if (calls >= 2) resolveSecond();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  const child = spawn(process.execPath, [fileURLToPath(new URL('./generation-recovery-worker.mjs', import.meta.url))], {
    env: {
      ...process.env,
      GENERATION_RECOVERY_TOKEN: 'test-only-recovery-token-1234567890',
      GENERATION_RECOVERY_BASE_URL: 'http://127.0.0.1:' + address.port,
      GENERATION_RECOVERY_INTERVAL_MS: '5000',
      GENERATION_RECOVERY_HTTP_TIMEOUT_MS: '2000',
      GENERATION_RECOVERY_BATCH_SIZE: '2',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += String(chunk); });
  child.stderr.on('data', (chunk) => { output += String(chunk); });
  try {
    await Promise.race([
      secondCall,
      new Promise((_, reject) => setTimeout(() => reject(new Error('second recovery tick timed out')), 12000)),
    ]);
    assert.ok(calls >= 2);
    assert.doesNotMatch(output, /test-only-recovery-token/);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 3000))]);
    server.close();
    await once(server, 'close');
  }
});
