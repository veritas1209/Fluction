#!/usr/bin/env bash
set -euo pipefail
live=/home/ubuntu/limbus
stage=/home/ubuntu/limbus-build-mobile-loading-20260907
test ! -e "$stage"
mkdir "$stage"
rsync -a --exclude=node_modules --exclude=.next "$live/" "$stage/"
cp -al "$live/node_modules" "$stage/node_modules"
cp /tmp/generate-mobile-loading-20260907.tsx "$stage/app/generate/page.tsx"
cd "$stage"
npm run build
