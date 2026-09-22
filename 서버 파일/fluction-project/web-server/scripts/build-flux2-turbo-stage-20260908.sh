#!/usr/bin/env bash
set -euo pipefail

LIVE=/home/ubuntu/limbus
STAGE=/home/ubuntu/limbus-build-flux2-turbo-20260908-v2
OVERLAY=/home/ubuntu/fluction-flux2-turbo-overlay-20260908.tar

test -d "$LIVE"
test -f "$OVERLAY"
test ! -e "$STAGE"
mkdir -p "$STAGE"
rsync -a --exclude node_modules --exclude .next "$LIVE/" "$STAGE/"
cp -al "$LIVE/node_modules" "$STAGE/node_modules"
tar -xf "$OVERLAY" -C "$STAGE"
cd "$STAGE"
npm run test:flux2-profiles
npx tsc --noEmit --incremental false
npm run build
test -s "$STAGE/.next/BUILD_ID"
printf 'STAGE_BUILD_OK path=%s build_id=%s\n' "$STAGE" "$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")"
