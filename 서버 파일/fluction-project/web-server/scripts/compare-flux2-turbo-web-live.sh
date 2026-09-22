#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
readonly local_root=/mnt/c/fluction-project/web-server
readonly temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT

sshpass -e ssh -T \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3 \
  'tar -C /home/ubuntu/limbus -cf - lib/workflow.ts app/api/generate/route.ts app/generate/page.tsx components/GenerationPanel.tsx package.json' \
  | tar -C "$temp" -xf -

for relative in \
  lib/workflow.ts \
  app/api/generate/route.ts \
  app/generate/page.tsx \
  components/GenerationPanel.tsx \
  package.json
do
  printf '===== LIVE_TO_LOCAL %s =====\n' "$relative"
  diff -u --label "live/$relative" --label "local/$relative" \
    "$temp/$relative" "$local_root/$relative" || status=$?
  if [[ "${status:-0}" -gt 1 ]]; then exit "$status"; fi
  unset status
done
