#!/usr/bin/env python3
"""Run the reviewed Sep09 UI-only cutover as one bounded SSH operation."""

from __future__ import annotations

import os
import hashlib
import stat
import sys

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = r"C:\Users\hajin\.ssh\known_hosts"
REMOTE_RUNNER = "/home/ubuntu/execute-credit-ui-cutover-20260909.sh"

REMOTE = r'''set -euo pipefail
readonly DEPLOY=/home/ubuntu/deploy-credit-ui-release-20260909.sh
readonly DRAIN=/home/ubuntu/verify-credits-lb-drain-20260908.mjs
readonly LIVE=/home/ubuntu/limbus
readonly GATE_STATE=/var/lib/fluction-credit-ui-deploy-20260909/nginx-gate-state.json
readonly NGINX_DEFAULT=/etc/nginx/sites-available/default
readonly NGINX_RATE=/etc/nginx/conf.d/rate-limit.conf
readonly NGINX_RATE_SHA=2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa
readonly PUBLIC=https://web-server.tail3bc5b7.ts.net

probe_status() {
  local method=$1 path=$2 expected=$3 actual
  actual=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
    --max-time 10 --user-agent 'Mozilla/5.0 FluctionReleaseCheck/20260909' \
    --request "$method" "$PUBLIC$path")
  test "$actual" = "$expected" || {
    echo "CREDIT_UI_PROBE_FAILED method=$method path=$path expected=$expected actual=$actual" >&2
    exit 1
  }
  echo "CREDIT_UI_PROBE_OK method=$method path=$path status=$actual"
}

test -f "$GATE_STATE"
maintenance=$(python3 -c 'import json; print(json.load(open("/var/lib/fluction-credit-ui-deploy-20260909/nginx-gate-state.json"))["maintenanceSha256"])')
test "$(sha256sum "$NGINX_DEFAULT" | awk '{print $1}')" = "$maintenance"
test "$(sha256sum "$NGINX_RATE" | awk '{print $1}')" = "$NGINX_RATE_SHA"
probe_status POST /api/generate 503
probe_status GET /api/generate/config 200

env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN \
  node --env-file=/etc/fluction/web.env --env-file="$LIVE/.env.local" "$DRAIN"
sleep 2
CREDIT_UI_DRAIN_CONFIRM=UI_LB_QUEUE_RUNNING_ACTIVE_ZERO_20260909 \
  bash "$DEPLOY" stop-web-after-drain
CREDIT_UI_SWAP_CONFIRM=SWAP_CREDIT_UI_WEB_20260909 bash "$DEPLOY" swap-start-web

probe_status GET / 200
probe_status GET /api/generate/config 200
probe_status POST /api/internal/generation-recovery 404
CREDIT_UI_CUTOVER_CONFIRM=DISABLE_UI_GENERATE_POST_GATE_20260909 bash "$DEPLOY" gate-off

probe_status POST /api/generate 401
probe_status GET /api/generate/config 200
probe_status POST /api/internal/generation-recovery 404
printf 'CREDIT_UI_RELEASE_STATE build_id=%s nextjs=%s worker=%s watchdog=%s nginx=%s\n' \
  "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" \
  "$(systemctl is-active nextjs.service)" \
  "$(systemctl is-active generation-recovery.service)" \
  "$(systemctl is-active nextjs-watchdog.timer)" \
  "$(systemctl is-active nginx.service)"
sha256sum "$LIVE/app/generate/page.tsx" \
  "$LIVE/components/GenerationPanel.tsx" \
  "$LIVE/scripts/check-credit-ui.mjs" \
  /etc/nginx/sites-available/default \
  /etc/nginx/conf.d/rate-limit.conf
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    client = paramiko.SSHClient()
    client.load_host_keys(KNOWN_HOSTS)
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
        payload = REMOTE.encode("utf-8")
        expected = hashlib.sha256(payload).hexdigest()
        sftp = client.open_sftp()
        try:
            try:
                current = sftp.lstat(REMOTE_RUNNER)
            except FileNotFoundError:
                current = None
            if current is not None:
                digest = hashlib.sha256()
                with sftp.file(REMOTE_RUNNER, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        digest.update(chunk)
                if (
                    not stat.S_ISREG(current.st_mode)
                    or current.st_uid != 1000
                    or stat.S_IMODE(current.st_mode) != 0o700
                    or digest.hexdigest() != expected
                ):
                    raise RuntimeError("remote cutover runner mismatch")
            else:
                temporary = REMOTE_RUNNER + ".uploading"
                try:
                    sftp.lstat(temporary)
                except FileNotFoundError:
                    pass
                else:
                    raise RuntimeError("remote cutover temporary path exists")
                with sftp.file(temporary, "w") as handle:
                    handle.write(payload)
                sftp.chmod(temporary, 0o700)
                sftp.rename(temporary, REMOTE_RUNNER)
        finally:
            sftp.close()
        stdin, stdout, stderr = client.exec_command(
            f"sudo -S -p '' bash {REMOTE_RUNNER}", timeout=300
        )
        stdin.write(password + "\n")
        stdin.channel.shutdown_write()
        output = stdout.read().decode("utf-8", "replace")
        error = stderr.read().decode("utf-8", "replace")
        status = stdout.channel.recv_exit_status()
        if output:
            sys.stdout.write(output)
        if status != 0:
            if error:
                sys.stderr.write(error)
            raise RuntimeError(f"cutover failed with status {status}")
        return 0
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"CREDIT_UI_CUTOVER_FAILED error={type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
