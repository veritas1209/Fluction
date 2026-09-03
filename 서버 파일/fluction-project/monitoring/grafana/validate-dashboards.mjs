import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dashboardDirectory = path.join(root, 'provisioning', 'dashboards', 'json');
const prometheusUrl = process.env.PROMETHEUS_URL?.replace(/\/$/, '');
const expressions = new Set();

for (const filename of fs.readdirSync(dashboardDirectory).filter((name) => name.endsWith('.json'))) {
  const dashboard = JSON.parse(fs.readFileSync(path.join(dashboardDirectory, filename), 'utf8'));
  if (!dashboard.uid || !dashboard.title || !Array.isArray(dashboard.panels)) {
    throw new Error(`${filename}: invalid dashboard metadata`);
  }

  const ids = new Set();
  for (const panel of dashboard.panels) {
    if (ids.has(panel.id)) throw new Error(`${filename}: duplicate panel id ${panel.id}`);
    ids.add(panel.id);
    if (!panel.gridPos || panel.gridPos.x + panel.gridPos.w > 24) {
      throw new Error(`${filename}: panel ${panel.id} is outside the 24-column grid`);
    }
    for (const query of panel.targets ?? []) {
      if (query.expr) expressions.add(query.expr);
    }
  }

  console.log(`${filename}: ${dashboard.panels.length} panels`);
}

if (prometheusUrl) {
  let checked = 0;
  let withData = 0;
  const emptyExpressions = [];
  for (const original of expressions) {
    const expression = original
      .replaceAll('$__rate_interval', '5m')
      .replaceAll('$server', '.*')
      .replaceAll('$gpu', '.*');
    const response = await fetch(`${prometheusUrl}/api/v1/query?query=${encodeURIComponent(expression)}`);
    const payload = await response.json();
    if (!response.ok || payload.status !== 'success') {
      throw new Error(`PromQL failed: ${original}\n${payload.error ?? response.statusText}`);
    }
    if ((payload.data?.result ?? []).length > 0) {
      withData += 1;
    } else {
      emptyExpressions.push(original);
    }
    checked += 1;
  }
  console.log(`PromQL validated: ${checked} unique expressions`);
  console.log(`PromQL with current data: ${withData}/${checked}`);
  for (const expression of emptyExpressions) console.log(`No current series: ${expression}`);
}
