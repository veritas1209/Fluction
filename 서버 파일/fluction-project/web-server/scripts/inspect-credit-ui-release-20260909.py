#!/usr/bin/env python3
"""Read-only Sep09 UI release baseline inspection."""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


REMOTE = r'''set -euo pipefail
readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-ui-credits-20260909
readonly BACKUP=/home/ubuntu/limbus-before-ui-credits-20260909
readonly FAILED=/home/ubuntu/limbus-failed-ui-credits-20260909
test -d "$LIVE/node_modules" && test -s "$LIVE/.next/BUILD_ID"
test -d /home/ubuntu/limbus-before-ui-credits-20260908
test ! -e "$STAGE" && test ! -e "$BACKUP" && test ! -e "$FAILED"
build=$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")
[[ "$build" =~ ^[A-Za-z0-9_-]{8,64}$ ]]
echo "UI09_BASELINE build_id=$build node=$(node --version)"
df -Pk /home/ubuntu | awk 'NR==2 {print "UI09_DISK available_kb=" $4 " used_percent=" $5}'
sha256sum "$LIVE/app/generate/page.tsx" "$LIVE/components/GenerationPanel.tsx" "$LIVE/scripts/check-credit-ui.mjs" | sed "s#  $LIVE/#  #"
for unit in nextjs.service nextjs-watchdog.timer nextjs-watchdog.service generation-recovery.service nginx.service; do
  echo "UI09_UNIT unit=$unit active=$(systemctl is-active "$unit" 2>/dev/null || true) enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true) pid=$(systemctl show "$unit" -p MainPID --value 2>/dev/null || true)"
done
echo 'UI09_ENV_METADATA'
find "$LIVE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -printf '%f mode=%m uid=%U gid=%G\n' | LC_ALL=C sort
stat -c 'protected=%n mode=%a uid=%u gid=%g' \
  /etc/fluction/generation-recovery.env \
  /etc/systemd/system/nextjs.service.d/generation-recovery.conf \
  /etc/systemd/system/generation-recovery.service
printf 'UI09_NGINX default_sha256='; sha256sum /etc/nginx/sites-available/default | awk '{print $1}'
printf 'UI09_NGINX rate_sha256='; sha256sum /etc/nginx/conf.d/rate-limit.conf | awk '{print $1}'
echo 'UI09_PATHS stage=absent backup=absent failed=absent prior_ui_backup=present'
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    client = paramiko.SSHClient()
    client.load_host_keys(r"C:\Users\hajin\.ssh\known_hosts")
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect("100.111.72.3", username="ubuntu", password=password, look_for_keys=False,
                       allow_agent=False, timeout=10, banner_timeout=10, auth_timeout=10)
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
    except Exception as exc:
        print(f"UI09_BASELINE_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
