#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"

sshpass -e ssh -T \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3 '
    set -eu
    live=/home/ubuntu/limbus
    printf "WEB_LIVE_INSPECT_BEGIN\n"
    for relative in \
      lib/generation-profile.ts \
      lib/generation-profile-server.ts \
      lib/workflow.ts \
      app/api/generate/config/route.ts \
      app/api/generate/route.ts \
      app/generate/page.tsx \
      components/GenerationPanel.tsx \
      package.json
    do
      path="$live/$relative"
      if test -f "$path"; then
        printf "PRESENT %s " "$relative"
        sha256sum "$path" | cut -d" " -f1
      else
        printf "MISSING %s\n" "$relative"
      fi
    done
    printf "PROFILE_ENV "
    profile="$(sudo -n sed -n "s/^FLUX2_PROFILE=//p" /etc/fluction/web.env | tail -n 1)"
    if test -n "$profile"; then printf "%s\n" "$profile"; else printf "UNSET\n"; fi
    printf "NEXTJS_STATE "
    systemctl is-active nextjs
    printf "WEB_LIVE_INSPECT_COMPLETE\n"
  '
