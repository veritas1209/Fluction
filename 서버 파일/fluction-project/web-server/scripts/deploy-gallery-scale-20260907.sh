#!/usr/bin/env bash
set -euo pipefail
live=/home/ubuntu/limbus
stage=/home/ubuntu/limbus-build-gallery-scale-20260907
backup=/home/ubuntu/limbus-gallery-scale-backup-20260907
expected=1caaac77e15e521555f2d2ed5241a1a38e33f1fdee701548b454a608debd6f44
test "$(sha256sum "$live/components/SpaceGallery.tsx" | cut -d' ' -f1)" = "$expected"
test -f "$stage/.next/BUILD_ID"
test ! -e "$backup"
mkdir "$backup"
cp -a "$live/components/SpaceGallery.tsx" "$backup/SpaceGallery.tsx"
rsync -a --ignore-existing "$live/.next/static/" "$stage/.next/static/"
swapped=0
rollback() {
  trap - ERR
  cp -a "$backup/SpaceGallery.tsx" "$live/components/SpaceGallery.tsx"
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
cp -a "$stage/components/SpaceGallery.tsx" "$live/components/SpaceGallery.tsx"
sudo -n systemctl stop nextjs
mv "$live/.next" "$backup/.next"
swapped=1
mv "$stage/.next" "$live/.next"
sudo -n systemctl start nextjs
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/ -o "$backup/verified-home.html"
grep -q 'orbit-stage' "$backup/verified-home.html"
systemctl is-active --quiet nextjs
trap - ERR
echo "DEPLOYMENT_OK: desktop gallery scale and extended gradient"
echo "ROLLBACK_BACKUP: $backup"
