#!/usr/bin/env python3
"""Read-only named diagnostics after the UI swap."""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


REMOTE = r'''set -u
for path in /home/ubuntu/limbus /home/ubuntu/limbus-before-ui-credits-20260908 /home/ubuntu/limbus-failed-ui-credits-20260908; do
  if test -e "$path"; then echo "PATH present $path"; else echo "PATH absent $path"; fi
done
printf 'BUILD '; tr -d '\r\n' < /home/ubuntu/limbus/.next/BUILD_ID; echo
sha256sum /home/ubuntu/limbus/app/generate/page.tsx /home/ubuntu/limbus/components/GenerationPanel.tsx
for unit in nextjs.service generation-recovery.service nextjs-watchdog.timer nextjs-watchdog.service nginx.service; do
  echo "UNIT $unit active=$(systemctl is-active "$unit" 2>/dev/null || true) pid=$(systemctl show "$unit" -p MainPID --value 2>/dev/null || true)"
done
stat -c 'WORKER_ENV mode=%a uid=%u gid=%g' /etc/fluction/generation-recovery.env
sha256sum /etc/nginx/sites-available/default /etc/nginx/conf.d/rate-limit.conf
python3 -c 'import json; s=json.load(open("/var/lib/fluction-credit-ui-deploy-20260908/nginx-gate-state.json")); print("GATE maintenance="+s["maintenanceSha256"]+" pre="+s["preSha256"]+" rate="+s["rateSha256"])'
for url in http://127.0.0.1:3000/ http://127.0.0.1:3000/api/generate/config http://127.0.0.1:3000/api/internal/generation-recovery; do
  code=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 3 "$url" || true)
  echo "HTTP code=$code path=${url#http://127.0.0.1:3000}"
done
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
        status = stdout.channel.recv_exit_status()
        if output:
            sys.stdout.write(output)
        if status != 0:
            raise RuntimeError(f"diagnostic status {status}")
        return 0
    except Exception as exc:
        print(f"CREDIT_UI_DIAG_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
