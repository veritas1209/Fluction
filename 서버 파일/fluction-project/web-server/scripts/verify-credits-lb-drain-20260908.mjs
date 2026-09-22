const rawUrl = process.env.LB_URL || process.env.LOAD_BALANCER_URL || '';
const token = process.env.LB_SHARED_TOKEN || '';
if (!rawUrl || !token) throw new Error('LB URL/token environment is required');
const endpoint = new URL('/status', rawUrl);
const response = await fetch(endpoint, {
  headers: { 'X-LB-Token': token },
  signal: AbortSignal.timeout(10_000),
});
if (response.status !== 200) throw new Error(`LB status failed with HTTP ${response.status}`);
const status = await response.json();
const queueLength = Number(status.queue_length);
const queued = Number(status.jobs?.queued);
const running = Number(status.jobs?.running);
const nodes = Array.isArray(status.nodes) ? status.nodes : [];
const active = nodes.reduce((sum, node) => sum + Number(node?.active), 0);
if (![queueLength, queued, running, active].every(Number.isSafeInteger)) {
  throw new Error('LB status drain fields are missing or non-integer');
}
if (queueLength !== 0 || queued !== 0 || running !== 0 || active !== 0) {
  throw new Error(`LB not drained queue=${queueLength} queued=${queued} running=${running} active=${active}`);
}
console.log('CREDIT_LB_DRAIN_VERIFIED queue=0 queued=0 running=0 active=0');
