#!/usr/bin/env python3
"""Upload reviewed helpers and execute the approved credit/history cutover."""

from __future__ import annotations

import hashlib
import os
import pathlib
import stat
import sys

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
WEB_ROOT = pathlib.Path(__file__).resolve().parent.parent
REMOTE_DEPLOY = "/home/ubuntu/deploy-credit-page-release-20260909.sh"
REMOTE_GATE = "/home/ubuntu/credit-page-nginx-post-gate-20260909.py"
REMOTE_RUNNER = "/home/ubuntu/execute-credit-page-cutover-20260909.sh"
EXPECTED = {
    REMOTE_DEPLOY: "6a045ed3c39a6f2cc5d9aee79bb88e3300f7b3c1cf1776ef1a41bfc1dcf2759e",
    REMOTE_GATE: "b9b8f684aa2cac9768372e01245fde0206fc77030c02d76d4c1e906b1d0a72b0",
}

REMOTE = r'''set -euo pipefail
readonly DEPLOY=/home/ubuntu/deploy-credit-page-release-20260909.sh
readonly LIVE=/home/ubuntu/limbus
readonly DRAIN=/home/ubuntu/verify-credits-lb-drain-20260908.mjs
readonly PUBLIC=https://web-server.tail3bc5b7.ts.net
readonly OVERLAY_SHA=5ccc5650546ff3a44af6ea1790ebe07e277f98694784c3c8157f4a539204dfc4
GATE_ACTIVE=0
SWAPPED=0

probe_status() {
  local method=$1 path=$2 expected=$3 actual attempt
  for attempt in 1 2 3 4 5; do
    actual=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
      --max-time 10 --user-agent 'Mozilla/5.0 FluctionCreditPageRelease/20260909' \
      --request "$method" "$PUBLIC$path" || true)
    if test "$actual" = "$expected"; then
      echo "CREDIT_PAGE_PROBE_OK method=$method path=$path status=$actual"
      return 0
    fi
    sleep 1
  done
  echo "CREDIT_PAGE_PROBE_FAILED method=$method path=$path expected=$expected actual=$actual" >&2
  return 1
}

recover_on_error() {
  local status=$?
  local healthy=no
  trap - ERR
  set +e
  if test "$SWAPPED" -eq 1 && test "$GATE_ACTIVE" -eq 1; then
    CREDIT_PAGE_ROLLBACK_CONFIRM=ROLLBACK_CREDIT_PAGE_SOURCE_ONLY_20260909 \
      bash "$DEPLOY" rollback-source-keep-gate
    SWAPPED=0
  fi
  if test -d "$LIVE"; then
    test "$(systemctl is-active nextjs.service 2>/dev/null)" = active || systemctl start nextjs.service
    test "$(systemctl is-active generation-recovery.service 2>/dev/null)" = active || systemctl start generation-recovery.service
    test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null)" = active || systemctl start nextjs-watchdog.timer
    for _attempt in 1 2 3 4 5 6 7 8 9 10; do
      if curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/ >/dev/null \
        && curl --fail --silent --show-error --max-time 2 http://127.0.0.1:3000/api/generate/config >/dev/null; then
        healthy=yes
        break
      fi
      sleep 1
    done
  fi
  if test "$healthy" != yes \
    || test "$(systemctl is-active generation-recovery.service 2>/dev/null)" != active \
    || test "$(systemctl is-active nextjs-watchdog.timer 2>/dev/null)" != active; then
    echo "CREDIT_PAGE_CUTOVER_RECOVERY_FAILED original_status=$status gate_retained=$GATE_ACTIVE" >&2
    exit "$status"
  fi
  if test "$GATE_ACTIVE" -eq 1; then
    CREDIT_PAGE_CUTOVER_CONFIRM=DISABLE_CREDIT_PAGE_GENERATE_POST_GATE_20260909 \
      bash "$DEPLOY" gate-off
    if test "$?" -ne 0; then
      echo "CREDIT_PAGE_CUTOVER_RECOVERY_FAILED original_status=$status gate_retained=1" >&2
      exit "$status"
    fi
    GATE_ACTIVE=0
  fi
  echo "CREDIT_PAGE_CUTOVER_RECOVERED original_status=$status" >&2
  exit "$status"
}
trap recover_on_error ERR

CREDIT_PAGE_OVERLAY_SHA256="$OVERLAY_SHA" bash "$DEPLOY" preflight
CREDIT_PAGE_CUTOVER_CONFIRM=ENABLE_CREDIT_PAGE_GENERATE_POST_GATE_20260909 bash "$DEPLOY" gate-on
GATE_ACTIVE=1
probe_status POST /api/generate 503
probe_status GET /api/generate/config 200

env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN \
  node --env-file=/etc/fluction/web.env --env-file="$LIVE/.env.local" "$DRAIN"
sleep 2
CREDIT_PAGE_DRAIN_CONFIRM=CREDIT_PAGE_LB_QUEUE_RUNNING_ACTIVE_ZERO_20260909 \
  bash "$DEPLOY" stop-web-after-drain
CREDIT_PAGE_SWAP_CONFIRM=SWAP_CREDIT_PAGE_WEB_20260909 bash "$DEPLOY" swap-start-web
SWAPPED=1

probe_status GET / 200
probe_status GET /credit 200
probe_status GET /api/generate/config 200
probe_status GET /api/history 401
probe_status POST /api/internal/generation-recovery 404

python3 - <<'PY'
from pathlib import Path

root = Path('/home/ubuntu/limbus/.next/static/chunks')
required = ('결제 준비 중', '아직 결제할 수 없어요.', '15800', '4800', '9400', '25500', '39900')
for path in sorted(root.rglob('*.js')):
    value = path.read_text(encoding='utf-8', errors='replace')
    if all(marker in value for marker in required):
        print(f'CREDIT_PAGE_CATALOG_CHUNK path={path.relative_to(root)} checkout_disabled_text=yes prices=yes')
        break
else:
    raise SystemExit('credit storefront compiled markers missing')
PY

CREDIT_PAGE_CUTOVER_CONFIRM=DISABLE_CREDIT_PAGE_GENERATE_POST_GATE_20260909 bash "$DEPLOY" gate-off
GATE_ACTIVE=0
probe_status POST /api/generate 401
probe_status GET /credit 200
probe_status GET /api/generate/config 200
probe_status GET /api/history 401
probe_status POST /api/internal/generation-recovery 404

printf 'CREDIT_PAGE_RELEASE_STATE build_id=%s nextjs=%s worker=%s watchdog=%s nginx=%s\n' \
  "$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")" \
  "$(systemctl is-active nextjs.service)" \
  "$(systemctl is-active generation-recovery.service)" \
  "$(systemctl is-active nextjs-watchdog.timer)" \
  "$(systemctl is-active nginx.service)"
sha256sum "$LIVE/app/credit/page.tsx" \
  "$LIVE/app/credit/credit.module.css" \
  "$LIVE/lib/credit-products.ts" \
  "$LIVE/lib/history-credit.ts" \
  "$LIVE/app/history/page.tsx" \
  "$LIVE/app/api/history/route.ts" \
  "$LIVE/models/Generation.ts" \
  "$LIVE/components/UserDropdown.tsx" \
  "$LIVE/components/GenerationPanel.tsx" \
  "$LIVE/app/generate/page.tsx" \
  "$LIVE/lib/history-credit.test.ts" \
  "$LIVE/scripts/check-credit-page.mjs" \
  "$LIVE/scripts/test-history-credit-route.ts" \
  /etc/nginx/sites-available/default \
  /etc/nginx/conf.d/rate-limit.conf
trap - ERR
'''


def sha256(path: pathlib.Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def put_new(sftp: paramiko.SFTPClient, local: pathlib.Path, remote: str, mode: int) -> None:
    try:
        sftp.lstat(remote)
    except FileNotFoundError:
        pass
    else:
        raise RuntimeError(f"remote target already exists: {pathlib.PurePosixPath(remote).name}")
    temporary = remote + ".uploading"
    try:
        sftp.lstat(temporary)
    except FileNotFoundError:
        pass
    else:
        raise RuntimeError("remote temporary target exists")
    sftp.put(str(local), temporary)
    sftp.chmod(temporary, mode)
    sftp.rename(temporary, remote)
    current = sftp.lstat(remote)
    if not stat.S_ISREG(current.st_mode) or current.st_uid != 1000 or stat.S_IMODE(current.st_mode) != mode:
        raise RuntimeError("remote helper metadata mismatch")


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    scripts = WEB_ROOT / "scripts"
    uploads = {
        REMOTE_DEPLOY: scripts / "deploy-credit-page-release-20260909.sh",
        REMOTE_GATE: scripts / "credit-page-nginx-post-gate-20260909.py",
    }
    for remote, local in uploads.items():
        if not local.is_file() or sha256(local) != EXPECTED[remote]:
            raise RuntimeError("reviewed helper hash mismatch")
    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(HOST, username=USER, password=password, look_for_keys=False,
                       allow_agent=False, timeout=10, banner_timeout=10, auth_timeout=10)
        sftp = client.open_sftp()
        try:
            for remote, local in uploads.items():
                put_new(sftp, local, remote, 0o755)
                with sftp.file(remote, "rb") as handle:
                    digest = hashlib.sha256(handle.read()).hexdigest()
                if digest != EXPECTED[remote]:
                    raise RuntimeError("uploaded helper hash mismatch")
            payload = REMOTE.encode("utf-8")
            expected_runner = hashlib.sha256(payload).hexdigest()
            temporary = REMOTE_RUNNER + ".uploading"
            for path in (REMOTE_RUNNER, temporary):
                try:
                    sftp.lstat(path)
                except FileNotFoundError:
                    continue
                raise RuntimeError("remote cutover runner path exists")
            with sftp.file(temporary, "w") as handle:
                handle.write(payload)
            sftp.chmod(temporary, 0o700)
            sftp.rename(temporary, REMOTE_RUNNER)
            with sftp.file(REMOTE_RUNNER, "rb") as handle:
                if hashlib.sha256(handle.read()).hexdigest() != expected_runner:
                    raise RuntimeError("remote cutover runner hash mismatch")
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
        print(f"CREDIT_PAGE_CUTOVER_FAILED error={type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
