#!/usr/bin/env bash
set -euo pipefail

# Stepwise moderation-only cutover. No mode changes MongoDB or recovery secrets.
readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-moderation-category-20260909
readonly BACKUP=/home/ubuntu/limbus-before-moderation-category-20260909
readonly FAILED=/home/ubuntu/limbus-failed-moderation-category-20260909
readonly PREPARE=/home/ubuntu/prepare-moderation-category-release-20260909.sh
readonly OVERLAY=/home/ubuntu/fluction-moderation-category-overlay-20260909.tar
readonly BASELINE=/home/ubuntu/fluction-moderation-category-live-baseline-20260909.txt
readonly GATE=/home/ubuntu/moderation-category-nginx-post-gate-20260909.py
readonly GATE_STATE=/var/lib/fluction-moderation-category-deploy-20260909/nginx-gate-state.json
readonly NGINX_DEFAULT=/etc/nginx/sites-available/default
readonly NGINX_RATE=/etc/nginx/conf.d/rate-limit.conf
readonly NGINX_DEFAULT_SHA=bcb27f059c5a824d06c2b144358343e9f9da2333a0df4f476c3e7cd5460dafc1
readonly NGINX_RATE_SHA=2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa
readonly DRAIN=/home/ubuntu/verify-credits-lb-drain-20260908.mjs
readonly EXPECTED_LIVE_BUILD=e1LYQjjC9Xc2rJi5LmFQe

die() { echo "MODERATION_CATEGORY_CUTOVER_ERROR $*" >&2; exit 1; }
require_root() { test "$(id -u)" -eq 0 || die "must run as root"; }

require_gate_active() {
  test -f "$GATE_STATE" || die "moderation-category POST gate state missing"
  maintenance=$(python3 -c 'import json; print(json.load(open("/var/lib/fluction-moderation-category-deploy-20260909/nginx-gate-state.json"))["maintenanceSha256"])')
  [[ "$maintenance" =~ ^[0-9a-f]{64}$ ]] || die "invalid maintenance hash"
  test "$(sha256sum "$NGINX_DEFAULT" | awk '{print $1}')" = "$maintenance" \
    || die "moderation-category POST gate is not active"
}

require_web_stopped() {
  test "$(systemctl is-active nextjs.service 2>/dev/null || true)" = inactive || die "nextjs must be stopped"
  test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null || true)" = inactive || die "watchdog timer must be stopped"
  test "$(systemctl is-active nextjs-watchdog.service 2>/dev/null || true)" = inactive || die "watchdog service must be stopped"
}

preflight() {
  test -d "$LIVE" && test -d "$STAGE" || die "live or stage missing"
  test -s "$LIVE/.next/BUILD_ID" && test -s "$STAGE/.next/BUILD_ID" || die "BUILD_ID missing"
  test "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" = "$EXPECTED_LIVE_BUILD" || die "live build changed"
  test ! -e "$BACKUP" && test ! -e "$FAILED" || die "backup/failure path exists"
  test -f "$PREPARE" && test -f "$OVERLAY" && test -f "$BASELINE" && test -f "$GATE" || die "release evidence missing"
  test "$(sha256sum "$NGINX_DEFAULT" | awk '{print $1}')" = "$NGINX_DEFAULT_SHA" || die "Nginx default changed"
  test "$(sha256sum "$NGINX_RATE" | awk '{print $1}')" = "$NGINX_RATE_SHA" || die "Nginx rate config changed"
  test "$(systemctl is-active nextjs.service)" = active || die "nextjs inactive"
  test "$(systemctl is-active nextjs-watchdog.timer)" = active || die "watchdog timer inactive"
  test "$(systemctl is-active generation-recovery.service)" = active || die "worker inactive"
  test "$(stat -c '%a:%u:%g' /etc/fluction/generation-recovery.env)" = 600:0:0 || die "worker env permissions changed"
  if find "$STAGE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print -quit | grep -q .; then
    die "stage contains environment file"
  fi
  snapshot=$(mktemp /tmp/fluction-moderation-category-live.XXXXXX)
  trap 'rm -f -- "${snapshot:-}"' RETURN
  bash "$PREPARE" snapshot > "$snapshot"
  diff -u "$BASELINE" "$snapshot" || die "live UI baseline changed"
  rm -f -- "$snapshot"
  snapshot=
  trap - RETURN
  expected=${MODERATION_CATEGORY_OVERLAY_SHA256:-}
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || die "overlay hash confirmation required"
  test "$(sha256sum "$OVERLAY" | awk '{print $1}')" = "$expected" || die "overlay hash mismatch"
  while IFS= read -r path; do
    test -f "$STAGE/$path" || die "stage overlay file missing"
    test "$(tar -xOf "$OVERLAY" "$path" | sha256sum | awk '{print $1}')" \
      = "$(sha256sum "$STAGE/$path" | awk '{print $1}')" || die "stage overlay changed"
  done < <(bash "$PREPARE" manifest)
  echo "MODERATION_CATEGORY_CUTOVER_PREFLIGHT_OK live_build=$EXPECTED_LIVE_BUILD stage_build=$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")"
}

gate_on() {
  require_root
  test "${MODERATION_CATEGORY_CUTOVER_CONFIRM:-}" = ENABLE_MODERATION_CATEGORY_GENERATE_POST_GATE_20260909 || die "exact gate confirmation required"
  if ! MODERATION_CATEGORY_NGINX_GATE_CONFIRM=CHANGE_MODERATION_CATEGORY_EXACT_GENERATE_POST_GATE_20260909 python3 "$GATE" enable; then
    die "moderation-category gate helper failed before reload"
  fi
  if ! nginx -t || ! systemctl reload nginx.service; then
    MODERATION_CATEGORY_NGINX_GATE_CONFIRM=CHANGE_MODERATION_CATEGORY_EXACT_GENERATE_POST_GATE_20260909 python3 "$GATE" disable
    nginx -t
    systemctl reload nginx.service
    die "maintenance gate rejected; baseline restored"
  fi
  echo 'MODERATION_CATEGORY_POST_GATE_ACTIVE external_post_503_required=yes get_unchanged_required=yes'
}

stop_after_drain() {
  require_root
  test "${MODERATION_CATEGORY_DRAIN_CONFIRM:-}" = MODERATION_CATEGORY_LB_QUEUE_RUNNING_ACTIVE_ZERO_20260909 || die "exact drain confirmation required"
  require_gate_active
  test -f "$DRAIN" || die "drain checker missing"
  env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN \
    node --env-file=/etc/fluction/web.env --env-file="$LIVE/.env.local" "$DRAIN"
  systemctl stop nextjs-watchdog.timer
  systemctl stop nextjs-watchdog.service
  systemctl stop nextjs.service
  require_web_stopped
  test "$(systemctl is-active generation-recovery.service)" = active || die "worker changed during stop"
  echo 'MODERATION_CATEGORY_WEB_STOPPED worker=active'
}

restore_previous() {
  systemctl stop nextjs.service 2>/dev/null || true
  if test -d "$LIVE" && test ! -e "$FAILED"; then
    mv -- "$LIVE" "$FAILED"
  fi
  if test -d "$BACKUP" && test ! -e "$LIVE"; then
    mv -- "$BACKUP" "$LIVE"
  fi
  systemctl start nextjs.service
  systemctl restart generation-recovery.service
  systemctl start nextjs-watchdog.timer
}

swap_start() {
  require_root
  require_gate_active
  require_web_stopped
  test "${MODERATION_CATEGORY_SWAP_CONFIRM:-}" = SWAP_MODERATION_CATEGORY_WEB_20260909 || die "exact swap confirmation required"
  test -d "$STAGE" && test -d "$LIVE" || die "stage/live missing"
  test ! -e "$BACKUP" && test ! -e "$FAILED" || die "preservation path exists"
  test "$(systemctl is-active generation-recovery.service)" = active || die "worker must be active"

  env_count=0
  while IFS= read -r env_file; do
    cp -p -- "$env_file" "$STAGE/"
    env_count=$((env_count + 1))
  done < <(find "$LIVE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print)
  test "$env_count" -ge 1 || die "no runtime environment copied"

  mv -- "$LIVE" "$BACKUP"
  if ! mv -- "$STAGE" "$LIVE"; then
    mv -- "$BACKUP" "$LIVE"
    die "stage rename failed; previous live restored"
  fi
  if ! systemctl start nextjs.service; then
    restore_previous
    die "new moderation-category Web failed to start; previous source restored and gate retained"
  fi
  healthy=no
  for _attempt in $(seq 1 30); do
    if curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/ >/dev/null \
      && curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/api/generate/config >/dev/null; then
      healthy=yes
      break
    fi
    sleep 1
  done
  if test "$healthy" != yes; then
    restore_previous
    die "new moderation-category Web unhealthy; previous source restored and gate retained"
  fi
  if ! systemctl restart generation-recovery.service \
    || ! systemctl start nextjs-watchdog.timer \
    || test "$(systemctl is-active generation-recovery.service)" != active \
    || test "$(systemctl is-active nextjs-watchdog.timer)" != active; then
    restore_previous
    die "support service restart failed; previous source restored and gate retained"
  fi
  echo "MODERATION_CATEGORY_WEB_STARTED build_id=$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID") worker=restarted token=preserved watchdog=active gate=active"
}

rollback_keep_gate() {
  require_root
  require_gate_active
  test "${MODERATION_CATEGORY_ROLLBACK_CONFIRM:-}" = ROLLBACK_MODERATION_CATEGORY_SOURCE_ONLY_20260909 || die "exact rollback confirmation required"
  test -d "$BACKUP" && test -d "$LIVE" && test ! -e "$FAILED" || die "rollback paths invalid"
  systemctl stop nextjs-watchdog.timer
  systemctl stop nextjs-watchdog.service
  restore_previous
  echo 'MODERATION_CATEGORY_SOURCE_ROLLBACK_COMPLETE database=unchanged recovery_token=preserved gate=active'
}

gate_off() {
  require_root
  test "${MODERATION_CATEGORY_CUTOVER_CONFIRM:-}" = DISABLE_MODERATION_CATEGORY_GENERATE_POST_GATE_20260909 || die "exact ungate confirmation required"
  test "$(systemctl is-active nextjs.service)" = active || die "nextjs inactive"
  test "$(systemctl is-active generation-recovery.service)" = active || die "worker inactive"
  MODERATION_CATEGORY_NGINX_GATE_CONFIRM=CHANGE_MODERATION_CATEGORY_EXACT_GENERATE_POST_GATE_20260909 python3 "$GATE" disable
  if ! nginx -t || ! systemctl reload nginx.service; then
    MODERATION_CATEGORY_NGINX_GATE_CONFIRM=CHANGE_MODERATION_CATEGORY_EXACT_GENERATE_POST_GATE_20260909 python3 "$GATE" reenable
    nginx -t
    systemctl reload nginx.service
    die "ungate failed; maintenance gate restored"
  fi
  echo 'MODERATION_CATEGORY_POST_GATE_REMOVED external_unauth_post_401_required=yes'
}

case "${1:-}" in
  preflight) preflight ;;
  gate-on) gate_on ;;
  stop-web-after-drain) stop_after_drain ;;
  swap-start-web) swap_start ;;
  rollback-source-keep-gate) rollback_keep_gate ;;
  gate-off) gate_off ;;
  *) echo "usage: $0 {preflight|gate-on|stop-web-after-drain|swap-start-web|rollback-source-keep-gate|gate-off}" >&2; exit 64 ;;
esac
