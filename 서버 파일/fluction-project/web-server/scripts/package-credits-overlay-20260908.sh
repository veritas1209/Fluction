#!/usr/bin/env bash
set -euo pipefail

readonly SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
readonly WEB_ROOT=$(cd -- "$SCRIPT_DIR/.." && pwd)
readonly OUTPUT=${1:-/mnt/c/fluction-credits-web-overlay-20260908.tar}

test ! -e "$OUTPUT" || { echo "overlay output already exists: $OUTPUT" >&2; exit 1; }
manifest_file=$(mktemp /tmp/fluction-credits-package-manifest.XXXXXX)
trap 'rm -f -- "$manifest_file"' EXIT

cd "$WEB_ROOT"
bash "$SCRIPT_DIR/prepare-credits-stage-20260908.sh" manifest > "$manifest_file"
diff -u "$SCRIPT_DIR/credits-web-manifest-20260908.txt" "$manifest_file"
while IFS= read -r path; do
  test -f "$path" || { echo "manifest source missing: $path" >&2; exit 1; }
done < "$manifest_file"

tar -cf "$OUTPUT" -T "$manifest_file"
diff -u "$manifest_file" <(tar -tf "$OUTPUT")
printf 'CREDIT_OVERLAY_READY path=%s bytes=%s sha256=%s\n' \
  "$OUTPUT" "$(stat -c %s "$OUTPUT")" "$(sha256sum "$OUTPUT" | awk '{print $1}')"
