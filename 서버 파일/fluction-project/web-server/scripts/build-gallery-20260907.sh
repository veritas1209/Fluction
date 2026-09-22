#!/usr/bin/env bash
set -euo pipefail
live=/home/ubuntu/limbus
stage=/home/ubuntu/limbus-build-gallery-20260907
if [ -e "$stage" ]; then echo 'Stage already exists; refusing to overwrite'; exit 1; fi
mkdir "$stage"
rsync -a --exclude=node_modules --exclude=.next "$live/" "$stage/"
cp -al "$live/node_modules" "$stage/node_modules"
tar -xzf /tmp/fluction-gallery-20260907.tar.gz -C "$stage"
cd "$stage"
npm run build
