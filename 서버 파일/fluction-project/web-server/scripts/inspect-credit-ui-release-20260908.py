#!/usr/bin/env python3
"""Read-only preflight for the second, UI-only credit Web release."""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")

REMOTE = r'''set -euo pipefail
readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-ui-credits-20260908
readonly BACKUP=/home/ubuntu/limbus-before-ui-credits-20260908
readonly FAILED=/home/ubuntu/limbus-failed-ui-credits-20260908
readonly PRIOR=/home/ubuntu/limbus-before-credits-20260908

test -d "$LIVE"
test -d "$LIVE/node_modules"
test -s "$LIVE/.next/BUILD_ID"
test -d "$PRIOR"
test ! -e "$STAGE"
test ! -e "$BACKUP"
test ! -e "$FAILED"

build_id=$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")
[[ "$build_id" =~ ^[A-Za-z0-9_-]{8,64}$ ]]
echo "UI_RELEASE_INSPECT build_id=$build_id node=$(node --version)"
df -Pk /home/ubuntu | awk 'NR==2 {print "UI_RELEASE_DISK available_kb=" $4 " used_percent=" $5}'
sha256sum "$LIVE/app/generate/page.tsx" "$LIVE/components/GenerationPanel.tsx" \
  | sed "s#  $LIVE/#  #"

for unit in nextjs.service nextjs-watchdog.timer nextjs-watchdog.service generation-recovery.service nginx.service; do
  active=$(systemctl is-active "$unit" 2>/dev/null || true)
  enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true)
  printf 'UI_RELEASE_UNIT unit=%s active=%s enabled=%s\n' "$unit" "$active" "$enabled"
done

echo 'UI_RELEASE_ENV_METADATA'
find "$LIVE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) \
  -printf '%f mode=%m uid=%U gid=%G\n' | LC_ALL=C sort
for protected in \
  /etc/fluction/generation-recovery.env \
  /etc/systemd/system/nextjs.service.d/generation-recovery.conf \
  /etc/systemd/system/generation-recovery.service; do
  test -f "$protected"
  stat -c 'protected=%n mode=%a uid=%u gid=%g' "$protected"
done

printf 'UI_RELEASE_NGINX default_sha256='
sha256sum /etc/nginx/sites-available/default | awk '{print $1}'
printf 'UI_RELEASE_NGINX rate_sha256='
sha256sum /etc/nginx/conf.d/rate-limit.conf | awk '{print $1}'
echo 'UI_RELEASE_PATHS stage=absent backup=absent failed=absent prior_credit_backup=present'
echo 'UI_RELEASE_UPLOAD_HASHES'
for uploaded in \
  /home/ubuntu/prepare-credit-ui-release-20260908.sh \
  /home/ubuntu/deploy-credit-ui-release-20260908.sh \
  /home/ubuntu/credit-ui-nginx-post-gate-20260908.py \
  /home/ubuntu/fluction-credit-ui-overlay-20260908.tar; do
  if test -f "$uploaded"; then
    sha256sum "$uploaded"
  else
    printf 'MISSING  %s\n' "$uploaded"
  fi
done
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    if not KNOWN_HOSTS.is_file():
        raise RuntimeError("known_hosts is unavailable")
    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(
            HOST,
            username=USER,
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
            raise RuntimeError(f"read-only inspection failed with status {status}")
        return 0
    except Exception as exc:
        print(f"UI_RELEASE_INSPECT_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
