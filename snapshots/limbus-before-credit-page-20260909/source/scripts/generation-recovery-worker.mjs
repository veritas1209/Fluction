const token = process.env.GENERATION_RECOVERY_TOKEN || '';
const rawBaseUrl = process.env.GENERATION_RECOVERY_BASE_URL || 'http://127.0.0.1:3000';
function boundedInteger(name, fallback, minimum, maximum) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed)
    ? Math.max(minimum, Math.min(maximum, Math.trunc(parsed)))
    : fallback;
}
const intervalMs = boundedInteger('GENERATION_RECOVERY_INTERVAL_MS', 30000, 5000, 300000);
const timeoutMs = boundedInteger('GENERATION_RECOVERY_HTTP_TIMEOUT_MS', 15000, 1000, 30000);
const batchSize = boundedInteger('GENERATION_RECOVERY_BATCH_SIZE', 25, 1, 100);

if (Buffer.byteLength(token, 'utf8') < 32) {
  console.error('[generation-recovery-worker] GENERATION_RECOVERY_TOKEN must be at least 32 UTF-8 bytes');
  process.exit(1);
}

const baseUrl = new URL(rawBaseUrl);
if (baseUrl.protocol !== 'http:' || !['127.0.0.1', '::1', '[::1]', 'localhost'].includes(baseUrl.hostname)) {
  console.error('[generation-recovery-worker] base URL must be loopback HTTP');
  process.exit(1);
}
const endpoint = new URL('/api/internal/generation-recovery?limit=' + batchSize, baseUrl);
let running = false;
let failures = 0;
let timer;

function schedule(delay) {
  clearTimeout(timer);
  timer = setTimeout(tick, delay);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const summary = await response.json();
    failures = 0;
    console.log('[generation-recovery-worker]', JSON.stringify(summary));
    schedule(intervalMs);
  } catch (error) {
    failures += 1;
    const backoffMs = Math.min(300000, intervalMs * (2 ** Math.min(failures, 4)));
    console.error('[generation-recovery-worker] tick failed:', error instanceof Error ? error.message : 'unknown error');
    schedule(backoffMs);
  } finally {
    running = false;
  }
}

process.once('SIGINT', () => { clearTimeout(timer); process.exit(0); });
process.once('SIGTERM', () => { clearTimeout(timer); process.exit(0); });
void tick();
