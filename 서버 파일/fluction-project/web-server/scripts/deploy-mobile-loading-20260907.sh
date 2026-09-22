#!/usr/bin/env bash
set -euo pipefail
live=/home/ubuntu/limbus
stage=/home/ubuntu/limbus-build-mobile-loading-20260907
backup=/home/ubuntu/limbus-mobile-loading-backup-20260907
expected=770c1890ce7b3c86f7e34ef994700d4d39b13d78b654f9f1f73b5bf663734763
test "$(sha256sum "$live/app/generate/page.tsx" | cut -d' ' -f1)" = "$expected"
test -f "$stage/.next/BUILD_ID"
test ! -e "$backup"
mkdir "$backup"
cp -a "$live/app/generate/page.tsx" "$backup/page.tsx"
rsync -a --ignore-existing "$live/.next/static/" "$stage/.next/static/"
swapped=0
rollback() {
  trap - ERR
  cp -a "$backup/page.tsx" "$live/app/generate/page.tsx"
  if [ "$swapped" = 1 ]; then
    sudo -n systemctl stop nextjs
    if [ -d "$live/.next" ]; then mv "$live/.next" "$backup/failed-next"; fi
    mv "$backup/.next" "$live/.next"
  fi
  sudo -n systemctl start nextjs
  echo "Deployment failed; previous release restored."
  exit 1
}
trap rollback ERR
cp -a "$stage/app/generate/page.tsx" "$live/app/generate/page.tsx"
sudo -n systemctl stop nextjs
mv "$live/.next" "$backup/.next"
swapped=1
mv "$stage/.next" "$live/.next"
sudo -n systemctl start nextjs
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/ -o "$backup/verified-home.html"
systemctl is-active --quiet nextjs
trap - ERR
echo "DEPLOYMENT_OK: stable mobile generation waiting panel"
echo "ROLLBACK_BACKUP: $backup"
