#!/usr/bin/env bash
set -euo pipefail

# Phase 2 is intentionally stepwise. There is no "all" command: every write
# boundary requires a separate exact confirmation and parent review.

readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-build-credits-20260908
readonly PREPARE=/home/ubuntu/prepare-credits-stage-20260908.sh
readonly OVERLAY=/home/ubuntu/fluction-credits-web-overlay-20260908.tar
readonly BASELINE=/home/ubuntu/fluction-credits-live-baseline-20260908.txt
readonly RELEASE_BACKUP=/home/ubuntu/limbus-before-credits-20260908
readonly FAILED_RELEASE=/home/ubuntu/limbus-failed-credits-20260908
readonly STATE_DIR=/var/lib/fluction-credit-deploy-20260908
readonly NGINX_ACTIVE=/etc/nginx/sites-available/default
readonly DRAIN_CHECK=/home/ubuntu/verify-credits-lb-drain-20260908.mjs
readonly NGINX_PRE_SHA256=6637154b6ce0f324f8bd93dc3cf9f54d3016eb565502fee869b6c95b23da3171

die() { echo "CREDIT_CUTOVER_ERROR $*" >&2; exit 1; }
require_root() { test "$(id -u)" -eq 0 || die "must run as root"; }
require_stopped_web() {
  test "$(systemctl is-active nextjs.service 2>/dev/null || true)" = inactive || die "nextjs must be stopped"
  test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null || true)" = inactive || die "watchdog timer must be stopped"
  test "$(systemctl is-active nextjs-watchdog.service 2>/dev/null || true)" = inactive || die "watchdog service must be stopped"
}

preflight() {
  local snapshot overlay_hash path
  test -d "$LIVE" || die "live root missing"
  test -d "$STAGE" || die "stage root missing"
  test -s "$STAGE/.next/BUILD_ID" || die "stage BUILD_ID missing"
  test -f "$PREPARE" && test -f "$OVERLAY" && test -f "$BASELINE" || die "stage evidence missing"
  test "$(sha256sum "$NGINX_ACTIVE" | awk '{print $1}')" = "$NGINX_PRE_SHA256" || die "Nginx baseline changed"
  test "$(systemctl is-active nextjs.service)" = active || die "nextjs is not active"
  test "$(systemctl is-active nextjs-watchdog.timer)" = active || die "watchdog is not active"
  test ! -e "$RELEASE_BACKUP" || die "release backup already exists"
  if find "$STAGE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print -quit | grep -q .; then
    die "stage unexpectedly contains an environment file"
  fi
  snapshot=$(mktemp /tmp/fluction-credits-live-snapshot.XXXXXX)
  trap 'rm -f -- "$snapshot"' RETURN
  bash "$PREPARE" snapshot > "$snapshot"
  diff -u "$BASELINE" "$snapshot" || die "live source changed since baseline"
  overlay_hash=$(sha256sum "$OVERLAY" | awk '{print $1}')
  test "$overlay_hash" = "${CREDITS_OVERLAY_SHA256:-}" || die "overlay confirmation hash mismatch"
  while IFS= read -r path; do
    test -f "$STAGE/$path" || die "stage manifest file missing"
    test "$(tar -xOf "$OVERLAY" "$path" | sha256sum | awk '{print $1}')" \
      = "$(sha256sum "$STAGE/$path" | awk '{print $1}')" || die "stage overlay file changed"
  done < <(bash "$PREPARE" manifest)
  rm -f -- "$snapshot"
  snapshot=
  trap - RETURN
  printf 'CREDIT_CUTOVER_PREFLIGHT_OK live_build=%s stage_build=%s overlay_sha256=%s\n' \
    "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" "$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")" "$overlay_hash"
}

gate_on() {
  require_root
  test "${CREDITS_CUTOVER_CONFIRM:-}" = ENABLE_GENERATE_POST_GATE_20260908 || die "exact gate confirmation required"
  if ! CREDITS_NGINX_GATE_CONFIRM=CHANGE_EXACT_GENERATE_POST_GATE_20260908 \
    python3 "$STAGE/scripts/credits-nginx-post-gate-20260908.py" enable; then
    if test -f "$STATE_DIR/nginx-gate-state.json"; then
      CREDITS_NGINX_GATE_CONFIRM=CHANGE_EXACT_GENERATE_POST_GATE_20260908 \
        python3 "$STAGE/scripts/credits-nginx-post-gate-20260908.py" disable
      nginx -t
      systemctl reload nginx.service
    fi
    die "maintenance gate helper failed"
  fi
  if ! nginx -t; then
    CREDITS_NGINX_GATE_CONFIRM=CHANGE_EXACT_GENERATE_POST_GATE_20260908 \
      python3 "$STAGE/scripts/credits-nginx-post-gate-20260908.py" disable
    nginx -t
    die "maintenance config failed; original restored"
  fi
  if ! systemctl reload nginx.service; then
    CREDITS_NGINX_GATE_CONFIRM=CHANGE_EXACT_GENERATE_POST_GATE_20260908 \
      python3 "$STAGE/scripts/credits-nginx-post-gate-20260908.py" disable
    nginx -t
    systemctl reload nginx.service
    die "maintenance reload failed; original restored"
  fi
  echo 'CREDIT_GENERATE_POST_GATE_ACTIVE verify_external_503_required=yes'
}

stop_web_after_drain() {
  require_root
  test "${CREDITS_DRAIN_CONFIRM:-}" = LB_QUEUE_RUNNING_ACTIVE_ZERO_20260908 || die "exact LB drain confirmation required"
  test -f "$STATE_DIR/nginx-gate-state.json" || die "POST maintenance gate state missing"
  test -f "$DRAIN_CHECK" || die "reviewed LB drain checker missing"
  maintenance_hash=$(python3 -c 'import json; print(json.load(open("/var/lib/fluction-credit-deploy-20260908/nginx-gate-state.json"))["maintenanceSha256"])')
  test "$(sha256sum "$NGINX_ACTIVE" | awk '{print $1}')" = "$maintenance_hash" || die "POST maintenance gate is not the active config"
  env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN \
    node --env-file=/etc/fluction/web.env --env-file="$LIVE/.env.local" "$DRAIN_CHECK"
  systemctl stop nextjs-watchdog.timer
  systemctl stop nextjs-watchdog.service
  systemctl stop nextjs.service
  require_stopped_web
  echo 'CREDIT_WEB_STOPPED_AFTER_DRAIN'
}

run_db_gate() {
  local db_mode=$1
  shift
  test -f "$LIVE/.env.local" || die "live .env.local missing"
  (
    cd "$STAGE"
    sudo -u ubuntu env -u MONGODB_URI \
      CREDITS_EXPECT_DB_NAME="${CREDITS_EXPECT_DB_NAME:?required}" \
      "$@" \
      node --env-file="$LIVE/.env.local" --import tsx \
      ./scripts/credits-db-gate-20260908.ts "$db_mode"
  )
}

init_indexes() {
  require_root
  require_stopped_web
  test "${CREDITS_INDEX_CONFIRM:-}" = INIT_CREDIT_INDEXES_20260908 || die "exact index confirmation required"
  run_db_gate init-indexes CREDITS_DB_GATE_CONFIRM=INIT_CREDIT_INDEXES_20260908
  install -d -m 0700 "$STATE_DIR"
  umask 077
  printf 'ok\n' > "$STATE_DIR/indexes-ready"
}

migration_plan() {
  require_root
  require_stopped_web
  test -f "$STATE_DIR/indexes-ready" || die "indexes-ready marker missing"
  run_db_gate migration-plan CREDITS_CUTOVER_AT="${CREDITS_CUTOVER_AT:?required}"
}

migration_apply() {
  require_root
  require_stopped_web
  test -f "$STATE_DIR/indexes-ready" || die "indexes-ready marker missing"
  test "${CREDITS_MIGRATION_APPROVAL:-}" = APPLY_LEGACY_PRO_MIGRATION_20260908 || die "exact migration approval required"
  run_db_gate migration-apply \
    CREDITS_DB_GATE_CONFIRM=APPLY_LEGACY_PRO_MIGRATION_20260908 \
    CREDITS_MIGRATION_MODE=apply \
    CREDITS_MIGRATION_CONFIRM=APPLY_LEGACY_PRO_20260908 \
    CREDITS_MIGRATION_BACKUP_ID="${CREDITS_MIGRATION_BACKUP_ID:?required}" \
    CREDITS_CUTOVER_AT="${CREDITS_CUTOVER_AT:?required}"
  umask 077
  printf 'ok\n' > "$STATE_DIR/migration-applied"
}

swap_start_web() {
  require_root
  require_stopped_web
  test "${CREDITS_SWAP_CONFIRM:-}" = SWAP_CREDIT_WEB_20260908 || die "exact swap confirmation required"
  test -f "$STATE_DIR/migration-applied" || die "migration-applied marker missing"
  test ! -e "$RELEASE_BACKUP" || die "release backup already exists"
  while IFS= read -r env_file; do
    cp -p -- "$env_file" "$STAGE/"
  done < <(find "$LIVE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print)
  mv -- "$LIVE" "$RELEASE_BACKUP"
  if ! mv -- "$STAGE" "$LIVE"; then
    mv -- "$RELEASE_BACKUP" "$LIVE"
    die "stage rename failed; live restored"
  fi
  systemctl start nextjs.service
  for _attempt in $(seq 1 30); do
    if curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/ >/dev/null; then
      printf 'CREDIT_WEB_STARTED build_id=%s\n' "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")"
      return
    fi
    sleep 1
  done
  die "new Web did not become healthy; keep POST gate active and review before rollback"
}

install_worker() {
  require_root
  test "${CREDITS_WORKER_CONFIRM:-}" = INSTALL_CREDIT_RECOVERY_WORKER_20260908 || die "exact worker confirmation required"
  test "$(systemctl is-active nextjs.service)" = active || die "nextjs must be active"
  test ! -e /etc/fluction/generation-recovery.env || die "recovery env already exists"
  test ! -e /etc/systemd/system/generation-recovery.service || die "worker unit already exists"
  test ! -e /etc/systemd/system/nextjs.service.d/generation-recovery.conf || die "Next drop-in already exists"
  install -d -m 0755 /etc/fluction /etc/systemd/system/nextjs.service.d
  token=$(openssl rand -hex 32)
  env_temp=$(mktemp /etc/fluction/generation-recovery.env.XXXXXX)
  unit_temp=$(mktemp /etc/systemd/system/generation-recovery.service.XXXXXX)
  dropin_temp=$(mktemp /etc/systemd/system/nextjs.service.d/generation-recovery.conf.XXXXXX)
  trap 'rm -f -- "${env_temp:-}" "${unit_temp:-}" "${dropin_temp:-}"; unset token' RETURN
  printf 'GENERATION_RECOVERY_TOKEN=%s\nGENERATION_RECOVERY_BASE_URL=http://127.0.0.1:3000\nGENERATION_RECOVERY_INTERVAL_MS=30000\nGENERATION_RECOVERY_HTTP_TIMEOUT_MS=15000\nGENERATION_RECOVERY_BATCH_SIZE=25\n' "$token" > "$env_temp"
  chmod 0600 "$env_temp"
  printf '[Service]\nEnvironmentFile=/etc/fluction/generation-recovery.env\n' > "$dropin_temp"
  printf '[Unit]\nDescription=FLUCTION generation recovery\nWants=nextjs.service\nAfter=nextjs.service\n\n[Service]\nType=simple\nUser=ubuntu\nWorkingDirectory=/home/ubuntu/limbus\nEnvironmentFile=/etc/fluction/generation-recovery.env\nExecStart=/usr/bin/node scripts/generation-recovery-worker.mjs\nRestart=always\nRestartSec=5\nNoNewPrivileges=true\nPrivateTmp=true\n\n[Install]\nWantedBy=multi-user.target\n' > "$unit_temp"
  chmod 0644 "$dropin_temp" "$unit_temp"
  install -m 0600 "$env_temp" /etc/fluction/generation-recovery.env
  install -m 0644 "$dropin_temp" /etc/systemd/system/nextjs.service.d/generation-recovery.conf
  install -m 0644 "$unit_temp" /etc/systemd/system/generation-recovery.service
  rm -f -- "$env_temp" "$unit_temp" "$dropin_temp"
  env_temp= unit_temp= dropin_temp= token=
  trap - RETURN
  systemctl daemon-reload
  systemctl restart nextjs.service
  systemctl enable --now generation-recovery.service
  systemctl start nextjs-watchdog.timer
  test "$(systemctl is-active nextjs.service)" = active
  test "$(systemctl is-active generation-recovery.service)" = active
  echo 'CREDIT_RECOVERY_WORKER_ACTIVE token_logged=no base_url=loopback'
}

rollback_source_keep_gate() {
  require_root
  test "${CREDITS_ROLLBACK_CONFIRM:-}" = ROLLBACK_CREDIT_WEB_SOURCE_ONLY_20260908 || die "exact source rollback confirmation required"
  test -d "$RELEASE_BACKUP" || die "pre-credit source backup missing"
  test -d "$LIVE" || die "current live root missing"
  test ! -e "$FAILED_RELEASE" || die "failed-release preservation path already exists"
  test -f "$STATE_DIR/nginx-gate-state.json" || die "POST gate state missing"
  maintenance_hash=$(python3 -c 'import json; print(json.load(open("/var/lib/fluction-credit-deploy-20260908/nginx-gate-state.json"))["maintenanceSha256"])')
  test "$(sha256sum "$NGINX_ACTIVE" | awk '{print $1}')" = "$maintenance_hash" || die "POST gate must remain active during rollback"
  systemctl stop generation-recovery.service 2>/dev/null || true
  systemctl stop nextjs-watchdog.timer
  systemctl stop nextjs-watchdog.service
  systemctl stop nextjs.service
  require_stopped_web
  mv -- "$LIVE" "$FAILED_RELEASE"
  if ! mv -- "$RELEASE_BACKUP" "$LIVE"; then
    mv -- "$FAILED_RELEASE" "$LIVE"
    die "source rollback rename failed; new source restored"
  fi
  systemctl start nextjs.service
  test "$(systemctl is-active nextjs.service)" = active || die "old Web failed to start"
  echo 'CREDIT_SOURCE_ROLLBACK_COMPLETE post_gate=active database_restore=not-performed worker=stopped'
}

gate_off() {
  require_root
  test "${CREDITS_CUTOVER_CONFIRM:-}" = DISABLE_GENERATE_POST_GATE_20260908 || die "exact ungate confirmation required"
  CREDITS_NGINX_GATE_CONFIRM=CHANGE_EXACT_GENERATE_POST_GATE_20260908 \
    python3 "$LIVE/scripts/credits-nginx-post-gate-20260908.py" disable
  nginx -t
  systemctl reload nginx.service
  echo 'CREDIT_GENERATE_POST_GATE_REMOVED verify_external_post_required=yes'
}

case "${1:-}" in
  preflight) preflight ;;
  gate-on) gate_on ;;
  stop-web-after-drain) stop_web_after_drain ;;
  init-indexes) init_indexes ;;
  migration-plan) migration_plan ;;
  migration-apply) migration_apply ;;
  swap-start-web) swap_start_web ;;
  install-worker) install_worker ;;
  rollback-source-keep-gate) rollback_source_keep_gate ;;
  gate-off) gate_off ;;
  *) echo "usage: $0 {preflight|gate-on|stop-web-after-drain|init-indexes|migration-plan|migration-apply|swap-start-web|install-worker|rollback-source-keep-gate|gate-off}" >&2; exit 64 ;;
esac
