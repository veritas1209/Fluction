#!/usr/bin/env bash
set -euo pipefail
live=/home/ubuntu/limbus
stage=/home/ubuntu/limbus-build-gallery-20260907
backup=/home/ubuntu/limbus-gallery-backup-20260907
expected=6f4824c2a38e9a52191ff5586e4a83621edf8431cee24a934dc9f641a8827a3c
test "$(sha256sum "$live/app/page.tsx" | cut -d' ' -f1)" = "$expected"
test -f "$stage/.next/BUILD_ID"
test ! -e "$backup"
mkdir -p "$backup"
cp -a "$live/app/page.tsx" "$backup/page.tsx"
# Keep previous hashed JS/CSS assets available for already-open browser tabs.
cp -an "$live/.next/static/." "$stage/.next/static/"
swapped=0
rollback() {
  trap - ERR
  cp -a "$backup/page.tsx" "$live/app/page.tsx"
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
cp -a "$stage/public/gallery/"*-v2.webp "$live/public/gallery/"
cp -a "$stage/components/SpaceGallery.tsx" "$live/components/SpaceGallery.tsx"
cp -a "$stage/app/page.tsx" "$live/app/page.tsx"
cp -a "$stage/scripts/prepare-space-gallery.mjs" "$live/scripts/prepare-space-gallery.mjs"
sudo -n systemctl stop nextjs
mv "$live/.next" "$backup/.next"
swapped=1
mv "$stage/.next" "$live/.next"
sudo -n systemctl start nextjs
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/ -o "$backup/verified-home.html"
grep -q 'orbit-gallery' "$backup/verified-home.html"
for asset in "$live/public/gallery/"*-v2.webp; do
  curl -fsS -o /dev/null "http://127.0.0.1:3000/gallery/$(basename "$asset")"
done
systemctl is-active --quiet nextjs
trap - ERR
echo "DEPLOYMENT_OK: gallery assets and home page healthy"
echo "ROLLBACK_BACKUP: $backup"
