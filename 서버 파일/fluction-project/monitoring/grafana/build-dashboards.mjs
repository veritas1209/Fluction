import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = path.join(root, 'provisioning', 'dashboards', 'json');
const datasource = { type: 'prometheus', uid: '$DS_PROMETHEUS' };

const palette = {
  green: 'green',
  yellow: 'yellow',
  red: 'red',
  blue: 'blue',
};

let panelId = 0;

function target(expr, legendFormat = '', refId = 'A', instant = false) {
  return {
    datasource,
    editorMode: 'code',
    expr,
    instant,
    legendFormat,
    range: !instant,
    refId,
  };
}

function thresholds(steps) {
  return {
    mode: 'absolute',
    steps: steps.map(([value, color]) => ({ color, value })),
  };
}

function stat(title, expr, gridPos, options = {}) {
  const {
    unit = 'short',
    legend = '',
    min,
    max,
    steps = [[null, palette.green]],
    mappings = [],
    decimals,
  } = options;
  return {
    id: ++panelId,
    type: 'stat',
    title,
    datasource,
    gridPos,
    targets: [target(expr, legend, 'A', true)],
    fieldConfig: {
      defaults: {
        color: { mode: 'thresholds' },
        decimals,
        mappings,
        max,
        min,
        thresholds: thresholds(steps),
        unit,
      },
      overrides: [],
    },
    options: {
      colorMode: 'value',
      graphMode: 'area',
      justifyMode: 'auto',
      orientation: 'auto',
      reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false },
      showPercentChange: false,
      textMode: 'auto',
      wideLayout: true,
    },
  };
}

function gauge(title, expr, gridPos, options = {}) {
  const {
    unit = 'percent',
    legend = '',
    min = 0,
    max = 100,
    steps = [[null, palette.green], [80, palette.yellow], [90, palette.red]],
  } = options;
  return {
    id: ++panelId,
    type: 'gauge',
    title,
    datasource,
    gridPos,
    targets: [target(expr, legend, 'A', true)],
    fieldConfig: {
      defaults: {
        color: { mode: 'thresholds' },
        mappings: [],
        max,
        min,
        thresholds: thresholds(steps),
        unit,
      },
      overrides: [],
    },
    options: {
      minVizHeight: 75,
      minVizWidth: 75,
      orientation: 'auto',
      reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false },
      showThresholdLabels: false,
      showThresholdMarkers: true,
      sizing: 'auto',
    },
  };
}

function timeseries(title, queries, gridPos, options = {}) {
  const {
    unit = 'short',
    min,
    max,
    decimals,
    fillOpacity = 14,
    stacking = 'none',
  } = options;
  return {
    id: ++panelId,
    type: 'timeseries',
    title,
    datasource,
    gridPos,
    targets: queries.map((query, index) => target(
      query.expr,
      query.legend,
      String.fromCharCode(65 + index),
      false,
    )),
    fieldConfig: {
      defaults: {
        color: { mode: 'palette-classic' },
        custom: {
          axisBorderShow: false,
          axisCenteredZero: false,
          axisColorMode: 'text',
          axisLabel: '',
          axisPlacement: 'auto',
          barAlignment: 0,
          drawStyle: 'line',
          fillOpacity,
          gradientMode: 'none',
          hideFrom: { legend: false, tooltip: false, viz: false },
          insertNulls: false,
          lineInterpolation: 'smooth',
          lineWidth: 2,
          pointSize: 5,
          scaleDistribution: { type: 'linear' },
          showPoints: 'never',
          spanNulls: false,
          stacking: { group: 'A', mode: stacking },
          thresholdsStyle: { mode: 'off' },
        },
        decimals,
        mappings: [],
        max,
        min,
        thresholds: thresholds([[null, palette.green], [80, palette.yellow], [90, palette.red]]),
        unit,
      },
      overrides: [],
    },
    options: {
      legend: { calcs: ['lastNotNull', 'mean', 'max'], displayMode: 'table', placement: 'bottom', showLegend: true },
      tooltip: { hideZeros: false, mode: 'multi', sort: 'desc' },
    },
  };
}

function stateTimeline(title, expr, gridPos) {
  return {
    id: ++panelId,
    type: 'state-timeline',
    title,
    datasource,
    gridPos,
    targets: [target(expr, '{{server}}')],
    fieldConfig: {
      defaults: {
        color: { mode: 'thresholds' },
        mappings: [
          { type: 'value', options: { '0': { color: 'red', index: 0, text: 'DOWN' }, '1': { color: 'green', index: 1, text: 'UP' } } },
        ],
        thresholds: thresholds([[null, palette.red], [1, palette.green]]),
      },
      overrides: [],
    },
    options: {
      alignValue: 'left',
      legend: { displayMode: 'list', placement: 'bottom', showLegend: true },
      mergeValues: true,
      rowHeight: 0.9,
      showValue: 'auto',
      tooltip: { mode: 'single', sort: 'none' },
    },
  };
}

function datasourceVariable() {
  return {
    current: { selected: true, text: 'Prometheus', value: 'PBFA97CFB590B2093' },
    hide: 2,
    includeAll: false,
    label: 'Prometheus',
    multi: false,
    name: 'DS_PROMETHEUS',
    options: [],
    query: 'prometheus',
    refresh: 1,
    regex: '',
    skipUrlSync: true,
    type: 'datasource',
  };
}

function queryVariable(name, label, query, multi = true) {
  return {
    current: { selected: true, text: 'All', value: '$__all' },
    datasource,
    definition: query,
    hide: 0,
    includeAll: true,
    allValue: '.*',
    label,
    multi,
    name,
    options: [],
    query: { query, refId: `variable-${name}` },
    refresh: 1,
    regex: '',
    skipUrlSync: false,
    sort: 1,
    type: 'query',
  };
}

function dashboard(uid, title, description, tags, panels, variables = []) {
  return {
    annotations: {
      list: [{ builtIn: 1, datasource: { type: 'grafana', uid: '-- Grafana --' }, enable: true, hide: true, iconColor: 'rgba(0, 211, 255, 1)', name: 'Annotations & Alerts', type: 'dashboard' }],
    },
    description,
    editable: false,
    fiscalYearStartMonth: 0,
    graphTooltip: 1,
    id: null,
    links: [],
    liveNow: false,
    panels,
    refresh: '15s',
    schemaVersion: 41,
    tags: ['fluction', ...tags],
    templating: { list: [datasourceVariable(), ...variables] },
    time: { from: 'now-6h', to: 'now' },
    timepicker: {
      refresh_intervals: ['5s', '10s', '15s', '30s', '1m', '5m'],
      time_options: ['5m', '15m', '1h', '6h', '12h', '24h', '2d', '7d', '30d'],
    },
    timezone: 'browser',
    title,
    uid,
    version: 1,
    weekStart: '',
  };
}

function infrastructureDashboard() {
  panelId = 0;
  const server = 'server=~"$server"';
  return dashboard(
    'fluction-infrastructure',
    'Fluction 전체 서버 현황',
    'Web, DB, LB, GPU, Monitoring 서버의 가용성·CPU·메모리·디스크·네트워크를 한 화면에서 확인합니다.',
    ['infrastructure', 'node-exporter'],
    [
      stat('서버 가동 상태', `max by (server) (up{job="node",${server}})`, { x: 0, y: 0, w: 6, h: 5 }, {
        legend: '{{server}}',
        mappings: [{ type: 'value', options: { '0': { color: 'red', index: 0, text: 'DOWN' }, '1': { color: 'green', index: 1, text: 'UP' } } }],
        steps: [[null, palette.red], [1, palette.green]],
      }),
      gauge('현재 CPU 사용률', `100 - avg by (server) (rate(node_cpu_seconds_total{mode="idle",${server}}[$__rate_interval])) * 100`, { x: 6, y: 0, w: 6, h: 5 }, { legend: '{{server}}' }),
      gauge('현재 메모리 사용률', `100 * (1 - (node_memory_MemAvailable_bytes{${server}} / node_memory_MemTotal_bytes{${server}}))`, { x: 12, y: 0, w: 6, h: 5 }, { legend: '{{server}}' }),
      gauge('루트 디스크 사용률', `100 * (1 - node_filesystem_avail_bytes{mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs",${server}} / node_filesystem_size_bytes{mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs",${server}})`, { x: 18, y: 0, w: 6, h: 5 }, { legend: '{{server}}', steps: [[null, palette.green], [70, palette.yellow], [85, palette.red]] }),
      stateTimeline('서버 가용성 타임라인', `max by (server) (up{job="node",${server}})`, { x: 0, y: 5, w: 24, h: 7 }),
      timeseries('CPU 사용률 추이', [{ expr: `100 - avg by (server) (rate(node_cpu_seconds_total{mode="idle",${server}}[$__rate_interval])) * 100`, legend: '{{server}}' }], { x: 0, y: 12, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('메모리 사용률 추이', [{ expr: `100 * (1 - (node_memory_MemAvailable_bytes{${server}} / node_memory_MemTotal_bytes{${server}}))`, legend: '{{server}}' }], { x: 12, y: 12, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('루트 디스크 사용률 추이', [{ expr: `100 * (1 - node_filesystem_avail_bytes{mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs",${server}} / node_filesystem_size_bytes{mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs",${server}})`, legend: '{{server}}' }], { x: 0, y: 20, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('시스템 Load / CPU 코어', [
        { expr: `max by (server) (node_load1{${server}}) / count by (server) (node_cpu_seconds_total{mode="idle",${server}})`, legend: '{{server}} 1m' },
        { expr: `max by (server) (node_load5{${server}}) / count by (server) (node_cpu_seconds_total{mode="idle",${server}})`, legend: '{{server}} 5m' },
      ], { x: 12, y: 20, w: 12, h: 8 }, { unit: 'percentunit', min: 0 }),
      timeseries('네트워크 트래픽', [
        { expr: `sum by (server) (rate(node_network_receive_bytes_total{device!~"lo|docker.*|veth.*|br-.*",${server}}[$__rate_interval]))`, legend: '{{server}} 수신' },
        { expr: `-sum by (server) (rate(node_network_transmit_bytes_total{device!~"lo|docker.*|veth.*|br-.*",${server}}[$__rate_interval]))`, legend: '{{server}} 송신' },
      ], { x: 0, y: 28, w: 12, h: 8 }, { unit: 'Bps' }),
      timeseries('디스크 읽기·쓰기', [
        { expr: `sum by (server) (rate(node_disk_read_bytes_total{device!~"loop.*|ram.*",${server}}[$__rate_interval]))`, legend: '{{server}} 읽기' },
        { expr: `-sum by (server) (rate(node_disk_written_bytes_total{device!~"loop.*|ram.*",${server}}[$__rate_interval]))`, legend: '{{server}} 쓰기' },
      ], { x: 12, y: 28, w: 12, h: 8 }, { unit: 'Bps' }),
      timeseries('하드웨어 온도', [{ expr: `max by (server, chip, sensor) (node_hwmon_temp_celsius{${server}})`, legend: '{{server}} {{chip}} {{sensor}}' }], { x: 0, y: 36, w: 12, h: 8 }, { unit: 'celsius', min: 0 }),
      timeseries('서버 가동 시간', [{ expr: `max by (server) (time() - node_boot_time_seconds{${server}})`, legend: '{{server}}' }], { x: 12, y: 36, w: 12, h: 8 }, { unit: 's', min: 0 }),
    ],
    [queryVariable('server', '서버', 'label_values(node_uname_info, server)')],
  );
}

function gpuDashboard() {
  panelId = 0;
  const gpu = 'gpu=~"$gpu"';
  return dashboard(
    'fluction-gpu-scheduler',
    'Fluction GPU 및 생성 작업 현황',
    'GPU 장치 상태와 LB 미니 브로커의 큐·슬롯·처리 결과를 함께 보여줍니다.',
    ['gpu', 'dcgm', 'scheduler'],
    [
      stat('DCGM Exporter', 'max by (server) (up{job="nvidia-dcgm"})', { x: 0, y: 0, w: 4, h: 5 }, {
        legend: '{{server}}', mappings: [{ type: 'value', options: { '0': { color: 'red', index: 0, text: 'DOWN' }, '1': { color: 'green', index: 1, text: 'UP' } } }], steps: [[null, palette.red], [1, palette.green]],
      }),
      stat('정상 GPU 슬롯', 'sum(fluction_lb_gpu_healthy{enabled="true"})', { x: 4, y: 0, w: 4, h: 5 }, { unit: 'short' }),
      stat('대기 작업', 'fluction_lb_queue_length', { x: 8, y: 0, w: 4, h: 5 }, { steps: [[null, palette.green], [10, palette.yellow], [50, palette.red]] }),
      stat('실행 중 작업', 'fluction_lb_running_jobs', { x: 12, y: 0, w: 4, h: 5 }),
      stat('최장 대기 시간', 'fluction_lb_oldest_queued_age_seconds', { x: 16, y: 0, w: 4, h: 5 }, { unit: 's', steps: [[null, palette.green], [120, palette.yellow], [600, palette.red]] }),
      stat('LB 브로커 크기', 'fluction_lb_broker_bytes', { x: 20, y: 0, w: 4, h: 5 }, { unit: 'bytes', steps: [[null, palette.green], [536870912, palette.yellow], [1073741824, palette.red]] }),
      timeseries('GPU 사용률', [{ expr: `DCGM_FI_DEV_GPU_UTIL{${gpu}}`, legend: 'GPU {{gpu}} · {{modelName}}' }], { x: 0, y: 5, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('VRAM 사용률', [{ expr: `100 * DCGM_FI_DEV_FB_USED{${gpu}} / (DCGM_FI_DEV_FB_USED{${gpu}} + DCGM_FI_DEV_FB_FREE{${gpu}})`, legend: 'GPU {{gpu}}' }], { x: 12, y: 5, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('GPU 온도', [
        { expr: `DCGM_FI_DEV_GPU_TEMP{${gpu}}`, legend: 'GPU {{gpu}} 코어' },
        { expr: `DCGM_FI_DEV_MEMORY_TEMP{${gpu}}`, legend: 'GPU {{gpu}} 메모리' },
      ], { x: 0, y: 13, w: 12, h: 8 }, { unit: 'celsius', min: 0, max: 100 }),
      timeseries('GPU 전력 사용량', [{ expr: `DCGM_FI_DEV_POWER_USAGE{${gpu}}`, legend: 'GPU {{gpu}}' }], { x: 12, y: 13, w: 12, h: 8 }, { unit: 'watt', min: 0 }),
      timeseries('GPU 슬롯 사용량 / 용량', [
        { expr: 'fluction_lb_gpu_active', legend: '{{node}} 사용 중' },
        { expr: 'fluction_lb_gpu_capacity', legend: '{{node}} 최대 용량' },
      ], { x: 0, y: 21, w: 12, h: 8 }, { unit: 'short', min: 0 }),
      timeseries('큐와 최장 대기 시간', [
        { expr: 'fluction_lb_queue_length', legend: '대기 작업' },
        { expr: 'fluction_lb_running_jobs', legend: '실행 중' },
      ], { x: 12, y: 21, w: 12, h: 8 }, { unit: 'short', min: 0 }),
      timeseries('이미지 생성 처리율', [
        { expr: 'rate(fluction_lb_completed_total[$__rate_interval])', legend: '완료/s' },
        { expr: 'rate(fluction_lb_failed_total[$__rate_interval])', legend: '실패/s' },
        { expr: 'rate(fluction_lb_timed_out_total[$__rate_interval])', legend: '시간초과/s' },
        { expr: 'rate(fluction_lb_rejected_total[$__rate_interval])', legend: '거절/s' },
      ], { x: 0, y: 29, w: 12, h: 8 }, { unit: 'reqps', min: 0 }),
      timeseries('GPU 서버 CPU·메모리', [
        { expr: '100 - avg(rate(node_cpu_seconds_total{mode="idle",server="gpu-a"}[$__rate_interval])) * 100', legend: 'CPU' },
        { expr: '100 * (1 - node_memory_MemAvailable_bytes{server="gpu-a"} / node_memory_MemTotal_bytes{server="gpu-a"})', legend: '메모리' },
      ], { x: 12, y: 29, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
    ],
    [queryVariable('gpu', 'GPU', 'label_values(DCGM_FI_DEV_GPU_UTIL, gpu)')],
  );
}

function operationsDashboard() {
  panelId = 0;
  return dashboard(
    'fluction-db-lb-operations',
    'Fluction DB · LB · 운영 현황',
    'MongoDB 백업, LB 처리량, Prometheus 저장소와 현재 경보를 운영 관점에서 확인합니다.',
    ['database', 'load-balancer', 'operations'],
    [
      stat('MongoDB 상태', 'mongodb_up', { x: 0, y: 0, w: 4, h: 5 }, {
        mappings: [{ type: 'value', options: { '0': { color: 'red', index: 0, text: 'DOWN' }, '1': { color: 'green', index: 1, text: 'UP' } } }], steps: [[null, palette.red], [1, palette.green]],
      }),
      stat('마지막 백업 경과', 'clamp_min(time() - max(fluction_mongodb_backup_last_success_timestamp_seconds), 0)', { x: 4, y: 0, w: 4, h: 5 }, { unit: 's', steps: [[null, palette.green], [86400, palette.yellow], [108000, palette.red]] }),
      stat('백업 보관 파일', 'fluction_mongodb_backup_files', { x: 8, y: 0, w: 4, h: 5 }, { steps: [[null, palette.yellow], [7, palette.green], [8, palette.yellow]] }),
      stat('LB 상태', 'max(up{job="fluction-lb"})', { x: 12, y: 0, w: 4, h: 5 }, {
        mappings: [{ type: 'value', options: { '0': { color: 'red', index: 0, text: 'DOWN' }, '1': { color: 'green', index: 1, text: 'UP' } } }], steps: [[null, palette.red], [1, palette.green]],
      }),
      stat('현재 경고', 'sum(ALERTS{alertstate="firing"}) or vector(0)', { x: 16, y: 0, w: 4, h: 5 }, { steps: [[null, palette.green], [1, palette.yellow], [5, palette.red]] }),
      stat('Critical 경고', 'sum(ALERTS{alertstate="firing",severity="critical"}) or vector(0)', { x: 20, y: 0, w: 4, h: 5 }, { steps: [[null, palette.green], [1, palette.red]] }),
      timeseries('DB 서버 CPU·메모리', [
        { expr: '100 - avg(rate(node_cpu_seconds_total{mode="idle",server="db-server"}[$__rate_interval])) * 100', legend: 'CPU' },
        { expr: '100 * (1 - node_memory_MemAvailable_bytes{server="db-server"} / node_memory_MemTotal_bytes{server="db-server"})', legend: '메모리' },
      ], { x: 0, y: 5, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('DB 루트 디스크 사용률', [{ expr: '100 * (1 - node_filesystem_avail_bytes{server="db-server",mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs"} / node_filesystem_size_bytes{server="db-server",mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs"})', legend: 'db-server' }], { x: 12, y: 5, w: 12, h: 8 }, { unit: 'percent', min: 0, max: 100 }),
      timeseries('백업 파일 수·크기', [
        { expr: 'fluction_mongodb_backup_files', legend: '파일 수' },
      ], { x: 0, y: 13, w: 12, h: 8 }, { unit: 'short', min: 0 }),
      timeseries('마지막 백업 크기', [{ expr: 'fluction_mongodb_backup_last_size_bytes', legend: '백업 크기' }], { x: 12, y: 13, w: 12, h: 8 }, { unit: 'bytes', min: 0 }),
      timeseries('LB 요청 처리 결과', [
        { expr: 'rate(fluction_lb_requests_total[$__rate_interval])', legend: '접수/s' },
        { expr: 'rate(fluction_lb_completed_total[$__rate_interval])', legend: '완료/s' },
        { expr: 'rate(fluction_lb_failed_total[$__rate_interval])', legend: '실패/s' },
        { expr: 'rate(fluction_lb_rejected_total[$__rate_interval])', legend: '거절/s' },
      ], { x: 0, y: 21, w: 12, h: 8 }, { unit: 'reqps', min: 0 }),
      timeseries('LB 큐 상태', [
        { expr: 'fluction_lb_queue_length', legend: '대기 작업' },
        { expr: 'fluction_lb_running_jobs', legend: '실행 중' },
        { expr: 'fluction_lb_oldest_queued_age_seconds', legend: '최장 대기(초)' },
      ], { x: 12, y: 21, w: 12, h: 8 }, { unit: 'short', min: 0 }),
      timeseries('Prometheus 저장소 사용량', [{ expr: 'prometheus_tsdb_storage_blocks_bytes', legend: 'TSDB 블록' }], { x: 0, y: 29, w: 12, h: 8 }, { unit: 'bytes', min: 0 }),
      timeseries('발생 중 경고 수', [
        { expr: 'sum by (severity) (ALERTS{alertstate="firing"})', legend: '{{severity}}' },
      ], { x: 12, y: 29, w: 12, h: 8 }, { unit: 'short', min: 0, stacking: 'normal' }),
    ],
  );
}

fs.mkdirSync(outputDirectory, { recursive: true });

const dashboards = [
  ['fluction-infrastructure.json', infrastructureDashboard()],
  ['fluction-gpu-scheduler.json', gpuDashboard()],
  ['fluction-db-lb-operations.json', operationsDashboard()],
];

for (const [filename, content] of dashboards) {
  fs.writeFileSync(path.join(outputDirectory, filename), `${JSON.stringify(content, null, 2)}\n`, 'utf8');
}

console.log(`Generated ${dashboards.length} dashboards in ${outputDirectory}`);
