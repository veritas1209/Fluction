#!/usr/bin/env python3
"""Read-only post-swap verification for the UI-only release."""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


HOST = "100.111.72.3"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
REMOTE = r'''set -euo pipefail
readonly LIVE=/home/ubuntu/limbus
readonly BACKUP=/home/ubuntu/limbus-before-ui-credits-20260908
readonly FAILED=/home/ubuntu/limbus-failed-ui-credits-20260908
test -d "$LIVE" && test -d "$BACKUP" && test ! -e "$FAILED"
test "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" = _xEEryW12lmzWvTdxt2xr
test "$(sha256sum "$LIVE/app/generate/page.tsx" | cut -d' ' -f1)" = 3057715fdc51c8451f68e237b5ef2f648579348fe257a15395b98137731ae939
test "$(sha256sum "$LIVE/components/GenerationPanel.tsx" | cut -d' ' -f1)" = 6acccdf4f1961e96d0a93b58d8bb2dda22036e5bf017f3fe786a06f125e12d37
test "$(systemctl is-active nextjs.service)" = active
test "$(systemctl is-active generation-recovery.service)" = active
test "$(systemctl is-active nextjs-watchdog.timer)" = active
test "$(stat -c '%a:%u:%g' /etc/fluction/generation-recovery.env)" = 600:0:0
test "$(sha256sum /etc/nginx/conf.d/rate-limit.conf | cut -d' ' -f1)" = 2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa
maintenance=$(python3 -c 'import json; print(json.load(open("/var/lib/fluction-credit-ui-deploy-20260908/nginx-gate-state.json"))["maintenanceSha256"])')
test "$(sha256sum /etc/nginx/sites-available/default | cut -d' ' -f1)" = "$maintenance"
curl --fail --silent --show-error --max-time 3 http://127.0.0.1:3000/ >/dev/null
curl --fail --silent --show-error --max-time 3 http://127.0.0.1:3000/api/generate/config >/dev/null
internal=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 3 http://127.0.0.1:3000/api/internal/generation-recovery)
test "$internal" = 404
printf 'CREDIT_UI_LIVE_OK build_id=%s next_pid=%s worker_pid=%s gate_sha256=%s rate_sha256=%s internal_unauth=%s\n' \
  "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" \
  "$(systemctl show nextjs.service -p MainPID --value)" \
  "$(systemctl show generation-recovery.service -p MainPID --value)" \
  "$maintenance" \
  "$(sha256sum /etc/nginx/conf.d/rate-limit.conf | cut -d' ' -f1)" \
  "$internal"
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(HOST, username="ubuntu", password=password, look_for_keys=False,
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
            raise RuntimeError(f"live verification failed with status {status}")
        return 0
    except Exception as exc:
        print(f"CREDIT_UI_LIVE_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
