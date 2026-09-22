#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
readonly parent=/mnt/c/fluction-project/benchmark-artifacts
readonly target="$parent/fluction-benchmark-20260908-smoke"

test ! -e "$target"
mkdir -p "$parent"
sshpass -e scp -r \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3:/home/ubuntu/fluction-benchmark-20260908-smoke \
  "$parent/"
test -f "$target/results.json"
sha256sum "$target"/*.png "$target/results.json"
