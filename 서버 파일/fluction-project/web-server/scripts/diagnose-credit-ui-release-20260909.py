#!/usr/bin/env python3
"""Read-only recovery inspection for interrupted Sep09 UI staging."""

from __future__ import annotations

import os
import sys

import paramiko


REMOTE = r'''set -u
readonly LIVE=/home/ubuntu/limbus
readonly STAGE=/home/ubuntu/limbus-ui-credits-20260909
for path in \
  "$STAGE" \
  /home/ubuntu/limbus-before-ui-credits-20260909 \
  /home/ubuntu/limbus-failed-ui-credits-20260909 \
  /home/ubuntu/fluction-credit-ui-overlay-20260909.tar \
  /home/ubuntu/fluction-credit-ui-live-baseline-20260909.txt \
  /home/ubuntu/prepare-credit-ui-release-20260909.sh \
  /home/ubuntu/deploy-credit-ui-release-20260909.sh \
  /home/ubuntu/credit-ui-nginx-post-gate-20260909.py \
  /var/lib/fluction-credit-ui-deploy-20260909/nginx-gate-state.json; do
  if test -e "$path"; then
    stat -c 'UI09_REMOTE present path=%n type=%F size=%s mode=%a uid=%u gid=%g mtime=%Y' "$path"
  else
    echo "UI09_REMOTE absent path=$path"
  fi
done

echo "UI09_LIVE build=$(tr -d '\r\n' < "$LIVE/.next/BUILD_ID")"
sha256sum "$LIVE/app/generate/page.tsx" "$LIVE/components/GenerationPanel.tsx" "$LIVE/scripts/check-credit-ui.mjs"
for unit in nextjs.service nextjs-watchdog.timer nextjs-watchdog.service generation-recovery.service nginx.service; do
  echo "UI09_UNIT unit=$unit active=$(systemctl is-active "$unit" 2>/dev/null || true) enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true) pid=$(systemctl show "$unit" -p MainPID --value 2>/dev/null || true)"
done
sha256sum /etc/nginx/sites-available/default /etc/nginx/conf.d/rate-limit.conf
python3 - <<'PY'
from pathlib import Path

root = Path("/home/ubuntu/limbus/.next/static/chunks")
markers = (
    "만들고 싶은 이미지를 설명해주세요",
    "FAST",
    "ADVANCED",
    "Steps",
    "Seed",
    "화면 비율",
    "비용 세부",
    "생성 후 예상 잔액",
)
for path in sorted(root.rglob("*.js")):
    content = path.read_text(encoding="utf-8", errors="replace")
    found = [marker for marker in markers if marker in content]
    if found:
        print(f"UI09_CHUNK path={path.relative_to(root)} markers={'|'.join(found)}")
PY

if test -d "$STAGE"; then
  if test -s "$STAGE/.next/BUILD_ID"; then
    echo "UI09_STAGE build=$(tr -d '\r\n' < "$STAGE/.next/BUILD_ID")"
  else
    echo 'UI09_STAGE build=missing-or-incomplete'
  fi
  for file in app/generate/page.tsx components/GenerationPanel.tsx scripts/check-credit-ui.mjs; do
    if test -f "$STAGE/$file"; then sha256sum "$STAGE/$file"; else echo "UI09_STAGE_FILE missing $file"; fi
  done
  if find "$STAGE" -maxdepth 1 -type f \( -name '.env' -o -name '.env.*' \) -print -quit | grep -q .; then
    echo 'UI09_STAGE_ENV present'
  else
    echo 'UI09_STAGE_ENV absent'
  fi
  echo "UI09_STAGE_TOP entries=$(find "$STAGE" -mindepth 1 -maxdepth 1 -printf x | wc -c)"
  for path in "$STAGE/node_modules" "$STAGE/.ui-live-baseline"; do
    if test -e "$path"; then
      stat -c 'UI09_STAGE_PART present path=%n type=%F size=%s mode=%a uid=%u gid=%g' "$path"
    else
      echo "UI09_STAGE_PART absent path=$path"
    fi
  done
  df -Pk "$STAGE" | awk 'NR==2 {printf "UI09_DISK blocks=%s used=%s available=%s capacity=%s\n", $2, $3, $4, $5}'
  tar --version | sed -n '1{s/^/UI09_TAR /;p;}'
  tar -tvf /home/ubuntu/fluction-credit-ui-overlay-20260909.tar \
    | awk '{print "UI09_TAR_ENTRY mode=" $1 " size=" $3 " path=" $6}'
  for path in "$STAGE/app/generate" "$STAGE/components" "$STAGE/scripts"; do
    stat -c 'UI09_STAGE_PARENT path=%n mode=%a uid=%u gid=%g' "$path"
  done
  for root in "$LIVE/.ui-live-baseline" "$STAGE/.ui-live-baseline"; do
    if test -d "$root"; then
      echo "UI09_BASELINE_DIR path=$root"
      find "$root" -mindepth 1 -maxdepth 1 -printf 'UI09_BASELINE_ENTRY name=%f type=%y mode=%m uid=%U gid=%G\n' | LC_ALL=C sort
    else
      echo "UI09_BASELINE_DIR absent=$root"
    fi
  done
fi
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
            raise RuntimeError(f"diagnostic failed with status {status}")
        return 0
    except Exception as exc:
        print(f"UI09_DIAG_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
