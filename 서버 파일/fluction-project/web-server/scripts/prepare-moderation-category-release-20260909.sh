#!/usr/bin/env bash
set -euo pipefail

# Stage-only helper. It never changes live files, services, Nginx, or MongoDB.
readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-moderation-category-20260909
readonly OVERLAY=/home/ubuntu/fluction-moderation-category-overlay-20260909.tar
readonly BASELINE=/home/ubuntu/fluction-moderation-category-live-baseline-20260909.txt
readonly -a MANIFEST=(
  lib/moderation.ts
  lib/moderation-defaults.ts
  models/ModerationPolicy.ts
  models/ModerationEvent.ts
  app/api/admin/moderation/route.ts
  components/admin/ModerationPolicyPanel.tsx
  scripts/test-moderation-routing.ts
  scripts/test-moderation-admin-route.ts
  lib/generate-route.integration.test.ts
)
readonly -a LINT_FILES=(
  lib/moderation.ts
  lib/moderation-defaults.ts
  models/ModerationPolicy.ts
  models/ModerationEvent.ts
  app/api/admin/moderation/route.ts
  components/admin/ModerationPolicyPanel.tsx
  scripts/test-moderation-routing.ts
  scripts/test-moderation-admin-route.ts
  lib/generate-route.integration.test.ts
)

die() { echo "MODERATION_CATEGORY_STAGE_ERROR $*" >&2; exit 1; }

assert_safe_path() {
  local path=$1
  test -n "$path" || die "empty manifest path"
  [[ "$path" =~ ^[A-Za-z0-9._/-]+$ ]] || die "unsafe manifest path"
  [[ "$path" != /* && "$path" != *..* && "$path" != .env* && "$path" != */.env* ]] \
    || die "forbidden manifest path"
}

print_manifest() {
  local path
  for path in "${MANIFEST[@]}"; do
    assert_safe_path "$path"
    printf '%s\n' "$path"
  done | LC_ALL=C sort
}

snapshot_live() {
  local path
  test -d "$LIVE" || die "live root missing"
  for path in "${MANIFEST[@]}"; do
    assert_safe_path "$path"
    if test -f "$LIVE/$path"; then
      printf 'SHA256 %s %s\n' "$(sha256sum "$LIVE/$path" | awk '{print $1}')" "$path"
    elif test -e "$LIVE/$path"; then
      die "manifest target is not regular"
    else
      printf 'MISSING - %s\n' "$path"
    fi
  done
}

assert_baseline() {
  local kind expected path extra actual count=0
  test -f "$BASELINE" || die "baseline missing"
  while read -r kind expected path extra; do
    test -z "${extra:-}" || die "malformed baseline"
    assert_safe_path "$path"
    case "$kind" in
      SHA256)
        [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || die "invalid baseline digest"
        test -f "$LIVE/$path" || die "live file disappeared"
        actual=$(sha256sum "$LIVE/$path" | awk '{print $1}')
        test "$actual" = "$expected" || die "live baseline mismatch: $path"
        ;;
      MISSING)
        test "$expected" = - || die "invalid missing marker"
        test ! -e "$LIVE/$path" || die "new live target appeared"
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
  local expected actual list
  expected=${MODERATION_CATEGORY_OVERLAY_SHA256:-}
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || die "overlay hash is required"
  test -f "$OVERLAY" || die "overlay missing"
  actual=$(sha256sum "$OVERLAY" | awk '{print $1}')
  test "$actual" = "$expected" || die "overlay checksum mismatch"
  list=$(mktemp /tmp/fluction-moderation-category-overlay.XXXXXX)
  trap 'test -n "${list:-}" && rm -f -- "$list"' RETURN
  tar -tf "$OVERLAY" | grep -Ev '/$' | LC_ALL=C sort > "$list"
  diff -u <(print_manifest) "$list" || die "overlay manifest mismatch"
  if tar -tvf "$OVERLAY" | awk '$1 !~ /^-/ {bad=1} END {exit bad ? 0 : 1}'; then
    die "overlay contains non-regular entry"
  fi
  rm -f -- "$list"
  list=
  trap - RETURN
}

build_stage() {
  local path
  test "$(id -un)" = ubuntu || die "must run as ubuntu"
  test -d "$LIVE/node_modules" || die "live node_modules missing"
  test ! -e "$STAGE" || die "stage exists; preserve for review"
  assert_baseline
  assert_overlay

  mkdir -m 0755 "$STAGE"
  rsync -a \
    --exclude node_modules \
    --exclude .next \
    --exclude .ui-live-baseline \
    --exclude .credit-page-live-baseline \
    --exclude .moderation-category-live-baseline \
    --exclude '.env' \
    --exclude '.env.*' \
    "$LIVE/" "$STAGE/"
  cp -R --preserve=mode,timestamps --reflink=never \
    "$LIVE/node_modules" "$STAGE/node_modules"
  tar -xf "$OVERLAY" --no-same-owner --no-same-permissions -C "$STAGE"

  for path in "${MANIFEST[@]}"; do
    test -f "$STAGE/$path" || die "stage overlay file missing: $path"
    test "$(tar -xOf "$OVERLAY" "$path" | sha256sum | awk '{print $1}')" \
      = "$(sha256sum "$STAGE/$path" | awk '{print $1}')" || die "stage overlay changed: $path"
  done
  test "$(stat -c '%d:%i' "$LIVE/node_modules/next/package.json")" \
    != "$(stat -c '%d:%i' "$STAGE/node_modules/next/package.json")" \
    || die "node_modules copy unexpectedly shares inode"
  if find "$STAGE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print -quit | grep -q .; then
    die "stage contains an environment file"
  fi

  cd "$STAGE"
  export MONGODB_URI='mongodb://127.0.0.1:1/fluction_credit_page_build_disabled'
  export LB_URL='http://127.0.0.1:1'
  export LOAD_BALANCER_URL='http://127.0.0.1:1'
  export LB_SHARED_TOKEN='build-disabled'
  export GENERATION_RECOVERY_ENABLED='false'
  export GENERATION_RECOVERY_TOKEN=''
  export JWT_SECRET='synthetic-moderation-category-stage-build-only-not-for-runtime'

  ./node_modules/.bin/tsc --noEmit --incremental false
  ./node_modules/.bin/eslint "${LINT_FILES[@]}"
  node --import tsx --test scripts/test-moderation-routing.ts scripts/test-moderation-admin-route.ts
  npm run build
  test -s "$STAGE/.next/BUILD_ID" || die "stage BUILD_ID missing"
  printf 'MODERATION_CATEGORY_STAGE_BUILD_OK path=%s build_id=%s overlay_sha256=%s\n' \
    "$STAGE" "$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")" "$MODERATION_CATEGORY_OVERLAY_SHA256"
}

case "${1:-}" in
  manifest) print_manifest ;;
  snapshot) snapshot_live ;;
  build) build_stage ;;
  *) echo "usage: $0 {manifest|snapshot|build}" >&2; exit 64 ;;
esac
