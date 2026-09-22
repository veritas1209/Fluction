#!/usr/bin/env bash
set -euo pipefail

readonly live=/home/ubuntu/limbus
readonly backup=${1:-/home/ubuntu/limbus-flux2-turbo-backup-20260908}
readonly service=nextjs
readonly -a existing_paths=(lib/workflow.ts app/api/generate/route.ts app/generate/page.tsx components/GenerationPanel.tsx package.json)

test -d "$backup/source"
test -d "$backup/.next"
test -f "$backup/new-paths.txt"
test ! -e "$backup/replaced-turbo-next"
for path in "${existing_paths[@]}"; do test -f "$backup/source/$path"; done
while IFS= read -r path; do
  case "$path" in
    lib/generation-profile.ts|lib/generation-profile-server.ts|app/api/generate/config/route.ts|scripts/test-flux2-profiles.ts) ;;
    *) printf 'Refusing unexpected rollback path: %s\n' "$path" >&2; exit 1 ;;
  esac
done < "$backup/new-paths.txt"
sudo -n systemctl stop "$service"
for path in "${existing_paths[@]}"; do cp -a "$backup/source/$path" "$live/$path"; done
while IFS= read -r path; do
  case "$path" in
    lib/generation-profile.ts|lib/generation-profile-server.ts|app/api/generate/config/route.ts|scripts/test-flux2-profiles.ts)
      rm -f -- "$live/$path"
      ;;
    *)
      printf 'Refusing unexpected rollback path: %s\n' "$path" >&2
      exit 1
      ;;
  esac
done < "$backup/new-paths.txt"
if [ -d "$live/.next" ]; then mv "$live/.next" "$backup/replaced-turbo-next"; fi
mv "$backup/.next" "$live/.next"
sudo -n systemctl start "$service"
curl -fsS --retry 15 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/ -o "$backup/verified-rollback-home.html"
systemctl is-active --quiet "$service"
printf 'ROLLBACK_OK backup=%s\n' "$backup"
