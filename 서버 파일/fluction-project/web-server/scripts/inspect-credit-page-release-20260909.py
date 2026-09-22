#!/usr/bin/env python3
"""Read-only Web baseline for the Sep09 credit/history UI release."""

from __future__ import annotations

import os
import sys

import paramiko


REMOTE = r'''set -euo pipefail
readonly LIVE=/home/ubuntu/limbus
readonly -a RELEASE_PATHS=(
  /home/ubuntu/limbus-credit-page-20260909
  /home/ubuntu/limbus-before-credit-page-20260909
  /home/ubuntu/limbus-failed-credit-page-20260909
  /home/ubuntu/fluction-credit-page-overlay-20260909.tar
  /home/ubuntu/fluction-credit-page-live-baseline-20260909.txt
  /home/ubuntu/prepare-credit-page-release-20260909.sh
  /home/ubuntu/deploy-credit-page-release-20260909.sh
  /home/ubuntu/credit-page-nginx-post-gate-20260909.py
  /home/ubuntu/execute-credit-page-cutover-20260909.sh
  /var/lib/fluction-credit-page-deploy-20260909/nginx-gate-state.json
)
readonly -a CANDIDATES=(
  app/credit/page.tsx
  app/credit/credit.module.css
  lib/credit-products.ts
  lib/history-credit.ts
  app/history/page.tsx
  app/api/history/route.ts
  models/Generation.ts
  components/UserDropdown.tsx
  components/GenerationPanel.tsx
  app/generate/page.tsx
  lib/history-credit.test.ts
  scripts/check-credit-page.mjs
  scripts/test-history-credit-route.ts
)

test -d "$LIVE"
printf 'CREDIT_PAGE_LIVE build=%s\n' "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")"
for path in "${CANDIDATES[@]}"; do
  if test -f "$LIVE/$path"; then
    printf 'CREDIT_PAGE_SOURCE sha256=%s path=%s\n' \
      "$(sha256sum "$LIVE/$path" | awk '{print $1}')" "$path"
  elif test -e "$LIVE/$path"; then
    printf 'CREDIT_PAGE_SOURCE nonregular path=%s\n' "$path"
  else
    printf 'CREDIT_PAGE_SOURCE missing path=%s\n' "$path"
  fi
done
for path in "${RELEASE_PATHS[@]}"; do
  if test -e "$path"; then
    stat -c 'CREDIT_PAGE_PATH present path=%n type=%F size=%s mode=%a uid=%u gid=%g mtime=%Y' "$path"
  else
    printf 'CREDIT_PAGE_PATH absent path=%s\n' "$path"
  fi
done
for unit in nextjs.service generation-recovery.service nextjs-watchdog.timer nextjs-watchdog.service nginx.service; do
  printf 'CREDIT_PAGE_UNIT unit=%s active=%s enabled=%s pid=%s restarts=%s\n' \
    "$unit" \
    "$(systemctl is-active "$unit" 2>/dev/null || true)" \
    "$(systemctl is-enabled "$unit" 2>/dev/null || true)" \
    "$(systemctl show "$unit" -p MainPID --value 2>/dev/null || true)" \
    "$(systemctl show "$unit" -p NRestarts --value 2>/dev/null || true)"
done
stat -c 'CREDIT_PAGE_WORKER_ENV mode=%a uid=%u gid=%g' /etc/fluction/generation-recovery.env
sha256sum /etc/nginx/sites-available/default /etc/nginx/conf.d/rate-limit.conf
df -Pk "$LIVE" | awk 'NR==2 {printf "CREDIT_PAGE_DISK blocks=%s used=%s available=%s capacity=%s\n", $2, $3, $4, $5}'
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    client = paramiko.SSHClient()
    client.load_host_keys(r"C:\Users\hajin\.ssh\known_hosts")
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(
            "100.111.72.3",
            username="ubuntu",
            password=password,
            look_for_keys=False,
            allow_agent=False,
            timeout=10,
            banner_timeout=10,
            auth_timeout=10,
        )
        stdin, stdout, stderr = client.exec_command("bash -s", timeout=30)
        stdin.write(REMOTE)
        stdin.channel.shutdown_write()
        output = stdout.read().decode("utf-8", "replace")
        error = stderr.read().decode("utf-8", "replace")
        status = stdout.channel.recv_exit_status()
        if output:
            sys.stdout.write(output)
        if status != 0:
            if error:
                print("remote stderr suppressed", file=sys.stderr)
            raise RuntimeError(f"inspection failed with status {status}")
        return 0
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"CREDIT_PAGE_INSPECT_FAILED error={type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
