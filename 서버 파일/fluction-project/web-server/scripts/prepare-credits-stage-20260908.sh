#!/usr/bin/env bash
set -euo pipefail

# Phase 1 only: verify a frozen web overlay against an independently captured
# live baseline, clone live without secrets/build output, overlay, and build.
# This script never changes live files, services, LB state, or MongoDB.

readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-build-credits-20260908
readonly OVERLAY=/home/ubuntu/fluction-credits-web-overlay-20260908.tar
readonly BASELINE=/home/ubuntu/fluction-credits-live-baseline-20260908.txt

readonly -a MANIFEST=(
  app/admin/page.tsx
  app/api/admin/credits/reconcile/route.ts
  app/api/admin/stats/route.ts
  app/api/admin/users/route.ts
  'app/api/admin/users/[id]/route.ts'
  'app/api/admin/users/[id]/membership/route.ts'
  app/api/auth/me/route.ts
  app/api/generate/route.ts
  app/api/generate/config/route.ts
  app/api/generate/quote/route.ts
  app/api/generate/refund/route.ts
  app/api/internal/generation-recovery/route.ts
  app/generate/page.tsx
  app/history/page.tsx
  app/mypage/page.tsx
  components/GenerationPanel.tsx
  components/Navbar.tsx
  components/UserDropdown.tsx
  docs/generation-recovery-worker.md
  lib/credits.ts
  lib/credits-engine.ts
  lib/credits-migration-20260908.ts
  lib/credits-api-integration.test.ts
  lib/credits-core-domain.test.ts
  lib/credits-recovery.integration.test.ts
  lib/credits-standalone-mongo-20260908.test.ts
  lib/generation-profile-server.ts
  lib/generation-recovery-server.ts
  lib/generate-route.integration.test.ts
  lib/quota.ts
  models/CreditOperation.ts
  models/CreditWallet.ts
  models/GeneratedImageAccess.ts
  models/GenerationRequest.ts
  models/User.ts
  scripts/check-credit-ui.mjs
  scripts/credits-db-gate-20260908.ts
  scripts/credits-nginx-post-gate-20260908.py
  scripts/generation-recovery-worker.mjs
  scripts/generation-recovery-worker.test.mjs
  scripts/test-flux2-profiles.ts
)

die() {
  echo "CREDIT_STAGE_ERROR $*" >&2
  exit 1
}

assert_safe_path() {
  local path=$1
  test -n "$path" || die "empty manifest path"
  [[ "$path" != *' '* && "$path" != *$'\n'* && "$path" != *$'\r'* \
    && "$path" != *'\\'* && "$path" != *'*'* && "$path" != *'?'* ]] \
    || die "unsafe manifest path: $path"
  [[ "$path" != /* && "$path" != *'..'* && "$path" != .env* && "$path" != */.env* ]] \
    || die "forbidden manifest path: $path"
}

print_manifest() {
  local path
  local -a validated=()
  for path in "${MANIFEST[@]}"; do
    assert_safe_path "$path"
    validated+=("$path")
  done
  printf '%s\n' "${validated[@]}" | LC_ALL=C sort
}

snapshot_live() {
  local path
  test -d "$LIVE" || die "live root missing"
  for path in "${MANIFEST[@]}"; do
    assert_safe_path "$path"
    if test -f "$LIVE/$path"; then
      printf 'SHA256 %s %s\n' "$(sha256sum "$LIVE/$path" | awk '{print $1}')" "$path"
    elif test -e "$LIVE/$path"; then
      die "manifest target is not a regular file: $path"
    else
      printf 'MISSING - %s\n' "$path"
    fi
  done
}

assert_baseline() {
  local kind expected path actual count=0
  test -f "$BASELINE" || die "baseline missing"
  while read -r kind expected path extra; do
    test -z "${extra:-}" || die "malformed baseline"
    assert_safe_path "$path"
    case "$kind" in
      SHA256)
        [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || die "invalid baseline digest"
        test -f "$LIVE/$path" || die "live file disappeared: $path"
        actual=$(sha256sum "$LIVE/$path" | awk '{print $1}')
        test "$actual" = "$expected" || die "live baseline mismatch: $path"
        ;;
      MISSING)
        test "$expected" = - || die "invalid missing marker"
        test ! -e "$LIVE/$path" || die "new live target appeared: $path"
        ;;
      *) die "invalid baseline row" ;;
    esac
    count=$((count + 1))
  done < "$BASELINE"
  test "$count" -eq "${#MANIFEST[@]}" || die "baseline row count mismatch"
  diff -u <(awk '{print $3}' "$BASELINE" | LC_ALL=C sort) <(print_manifest) \
    || die "baseline manifest mismatch"
}

assert_overlay() {
  local expected_overlay_hash actual_overlay_hash overlay_list
  test -f "$OVERLAY" || die "overlay missing"
  expected_overlay_hash=${CREDITS_OVERLAY_SHA256:-}
  [[ "$expected_overlay_hash" =~ ^[0-9a-f]{64}$ ]] || die "CREDITS_OVERLAY_SHA256 is required"
  actual_overlay_hash=$(sha256sum "$OVERLAY" | awk '{print $1}')
  test "$actual_overlay_hash" = "$expected_overlay_hash" || die "overlay checksum mismatch"

  overlay_list=$(mktemp /tmp/fluction-credits-overlay-files-20260908.XXXXXX)
  trap 'test -n "${overlay_list:-}" && rm -f -- "$overlay_list"' RETURN
  tar -tf "$OVERLAY" | grep -Ev '/$' | LC_ALL=C sort > "$overlay_list"
  diff -u <(print_manifest) "$overlay_list" \
    || die "overlay contents differ from frozen manifest"
  if tar -tvf "$OVERLAY" | awk '$1 !~ /^-/ { bad=1 } END { exit bad ? 0 : 1 }'; then
    die "overlay contains a non-regular entry"
  fi
  rm -f -- "$overlay_list"
  overlay_list=
  trap - RETURN
}

build_stage() {
  test "$(id -un)" = ubuntu || die "must run as ubuntu"
  test -d "$LIVE" || die "live root missing"
  test -d "$LIVE/node_modules" || die "live node_modules missing"
  test ! -e "$STAGE" || die "stage already exists; preserve it for review"
  command -v rsync >/dev/null || die "rsync missing"
  command -v sha256sum >/dev/null || die "sha256sum missing"

  assert_baseline
  assert_overlay

  mkdir -m 0755 "$STAGE"
  rsync -a \
    --exclude node_modules \
    --exclude .next \
    --exclude '.env' \
    --exclude '.env.*' \
    "$LIVE/" "$STAGE/"
  cp -a "$LIVE/node_modules" "$STAGE/node_modules"
  tar -xf "$OVERLAY" --no-same-owner --no-same-permissions -C "$STAGE"

  cd "$STAGE"
  export MONGODB_URI='mongodb://127.0.0.1:1/fluction_credits_build_disabled'
  export LB_URL='http://127.0.0.1:1'
  export LOAD_BALANCER_URL='http://127.0.0.1:1'
  export LB_SHARED_TOKEN='build-disabled'
  export GENERATION_RECOVERY_ENABLED='false'
  export GENERATION_RECOVERY_TOKEN=''
  export JWT_SECRET='synthetic-stage-build-only-not-for-runtime'

  node --import tsx --test --test-reporter=spec \
    ./lib/credits-core-domain.test.ts \
    ./scripts/test-flux2-profiles.ts
  ./node_modules/.bin/tsc --noEmit --incremental false
  ./node_modules/.bin/eslint \
    app/admin/page.tsx app/api/admin/credits/reconcile/route.ts \
    app/api/admin/stats/route.ts app/api/admin/users/route.ts \
    'app/api/admin/users/[id]/route.ts' 'app/api/admin/users/[id]/membership/route.ts' \
    app/api/auth/me/route.ts app/api/generate/route.ts \
    app/api/generate/config/route.ts app/api/generate/quote/route.ts \
    app/api/generate/refund/route.ts app/api/internal/generation-recovery/route.ts \
    app/generate/page.tsx app/history/page.tsx app/mypage/page.tsx \
    components/GenerationPanel.tsx components/Navbar.tsx components/UserDropdown.tsx \
    lib/credits.ts lib/credits-engine.ts lib/credits-migration-20260908.ts \
    lib/generation-profile-server.ts lib/generation-recovery-server.ts lib/quota.ts \
    models/CreditOperation.ts models/CreditWallet.ts models/GeneratedImageAccess.ts \
    models/GenerationRequest.ts models/User.ts scripts/generation-recovery-worker.mjs
  npm run build
  test -s "$STAGE/.next/BUILD_ID" || die "stage BUILD_ID missing"
  printf 'CREDIT_STAGE_BUILD_OK path=%s build_id=%s overlay_sha256=%s\n' \
    "$STAGE" "$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")" "$CREDITS_OVERLAY_SHA256"
}

case "${1:-}" in
  manifest) print_manifest ;;
  snapshot) snapshot_live ;;
  build) build_stage ;;
  *) echo "usage: $0 {manifest|snapshot|build}" >&2; exit 64 ;;
esac
