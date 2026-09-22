#!/usr/bin/env bash
set -euo pipefail
readonly DEPLOY=/home/ubuntu/deploy-moderation-category-release-20260909.sh
readonly LIVE=/home/ubuntu/limbus
readonly DRAIN=/home/ubuntu/verify-credits-lb-drain-20260908.mjs
readonly PUBLIC=https://web-server.tail3bc5b7.ts.net
readonly OVERLAY_SHA=${MODERATION_CATEGORY_OVERLAY_SHA256:?}
GATE_ACTIVE=0
SWAPPED=0

probe_status() {
  local method=$1 path=$2 expected=$3 actual attempt
  for attempt in 1 2 3 4 5; do
    actual=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
      --max-time 10 --user-agent 'Mozilla/5.0 FluctionModerationCategoryRelease/20260909' \
      --request "$method" "$PUBLIC$path" || true)
    if test "$actual" = "$expected"; then
      echo "MODERATION_CATEGORY_PROBE_OK method=$method path=$path status=$actual"
      return 0
    fi
    sleep 1
  done
  echo "MODERATION_CATEGORY_PROBE_FAILED method=$method path=$path expected=$expected actual=$actual" >&2
  return 1
}

recover_on_error() {
  local status=$?
  local healthy=no
  trap - ERR
  set +e
  if test "$SWAPPED" -eq 1 && test "$GATE_ACTIVE" -eq 1; then
    MODERATION_CATEGORY_ROLLBACK_CONFIRM=ROLLBACK_MODERATION_CATEGORY_SOURCE_ONLY_20260909 \
      bash "$DEPLOY" rollback-source-keep-gate
    SWAPPED=0
  fi
  if test -d "$LIVE"; then
    test "$(systemctl is-active nextjs.service 2>/dev/null)" = active || systemctl start nextjs.service
    test "$(systemctl is-active generation-recovery.service 2>/dev/null)" = active || systemctl start generation-recovery.service
    test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null)" = active || systemctl start nextjs-watchdog.timer
    for _attempt in 1 2 3 4 5 6 7 8 9 10; do
      if curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/ >/dev/null \
        && curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/api/generate/config >/dev/null; then
        healthy=yes
        break
      fi
      sleep 1
    done
  fi
  if test "$healthy" != yes \
    || test "$(systemctl is-active generation-recovery.service 2>/dev/null)" != active \
    || test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null)" != active; then
    echo "MODERATION_CATEGORY_CUTOVER_RECOVERY_FAILED original_status=$status gate_retained=$GATE_ACTIVE" >&2
    exit "$status"
  fi
  if test "$GATE_ACTIVE" -eq 1; then
    MODERATION_CATEGORY_CUTOVER_CONFIRM=DISABLE_MODERATION_CATEGORY_GENERATE_POST_GATE_20260909 \
      bash "$DEPLOY" gate-off
    if test "$?" -ne 0; then
      echo "MODERATION_CATEGORY_CUTOVER_RECOVERY_FAILED original_status=$status gate_retained=1" >&2
      exit "$status"
    fi
    GATE_ACTIVE=0
  fi
  echo "MODERATION_CATEGORY_CUTOVER_RECOVERED original_status=$status" >&2
  exit "$status"
}
trap recover_on_error ERR

MODERATION_CATEGORY_OVERLAY_SHA256="$OVERLAY_SHA" bash "$DEPLOY" preflight
MODERATION_CATEGORY_CUTOVER_CONFIRM=ENABLE_MODERATION_CATEGORY_GENERATE_POST_GATE_20260909 bash "$DEPLOY" gate-on
GATE_ACTIVE=1
probe_status POST /api/generate 503
probe_status GET /api/generate/config 200

env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN \
  node --env-file=/etc/fluction/web.env --env-file="$LIVE/.env.local" "$DRAIN"
sleep 2
MODERATION_CATEGORY_DRAIN_CONFIRM=MODERATION_CATEGORY_LB_QUEUE_RUNNING_ACTIVE_ZERO_20260909 \
  bash "$DEPLOY" stop-web-after-drain
MODERATION_CATEGORY_SWAP_CONFIRM=SWAP_MODERATION_CATEGORY_WEB_20260909 bash "$DEPLOY" swap-start-web
SWAPPED=1

probe_status GET / 200
probe_status GET /credit 200
probe_status GET /api/generate/config 200
probe_status GET /api/history 401
probe_status POST /api/internal/generation-recovery 404

python3 - <<'PY'
from pathlib import Path

root = Path('/home/ubuntu/limbus/.next/static/chunks')
required = ('선정성 즉시 차단 점수', 'Qwen 맥락 검토')
for path in sorted(root.rglob('*.js')):
    value = path.read_text(encoding='utf-8', errors='replace')
    if all(marker in value for marker in required):
        print(f'MODERATION_CATEGORY_CATALOG_CHUNK path={path.relative_to(root)} moderation_labels=yes')
        break
else:
    raise SystemExit('moderation compiled markers missing')
PY

MODERATION_CATEGORY_CUTOVER_CONFIRM=DISABLE_MODERATION_CATEGORY_GENERATE_POST_GATE_20260909 bash "$DEPLOY" gate-off
GATE_ACTIVE=0
probe_status POST /api/generate 401
probe_status GET /credit 200
probe_status GET /api/generate/config 200
probe_status GET /api/history 401
probe_status POST /api/internal/generation-recovery 404

printf 'MODERATION_CATEGORY_RELEASE_STATE build_id=%s nextjs=%s worker=%s watchdog=%s nginx=%s\n' \
  "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" \
  "$(systemctl is-active nextjs.service)" \
  "$(systemctl is-active generation-recovery.service)" \
  "$(systemctl is-active nextjs-watchdog.timer)" \
  "$(systemctl is-active nginx.service)"
sha256sum "$LIVE/lib/moderation.ts" "$LIVE/lib/moderation-defaults.ts" "$LIVE/models/ModerationPolicy.ts" "$LIVE/models/ModerationEvent.ts" "$LIVE/app/api/admin/moderation/route.ts" "$LIVE/components/admin/ModerationPolicyPanel.tsx" "$LIVE/scripts/test-moderation-routing.ts" "$LIVE/scripts/test-moderation-admin-route.ts" "$LIVE/lib/generate-route.integration.test.ts" /etc/nginx/sites-available/default /etc/nginx/conf.d/rate-limit.conf
trap - ERR
