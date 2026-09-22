#!/usr/bin/env python3
"""Read-only credit deployment inspection over pinned OpenSSH known_hosts."""

from __future__ import annotations

import argparse
import os
import pathlib
import sys

import paramiko


HOSTS = {
    "web": "100.111.72.3",
    "lb": "100.107.13.7",
    "db": "100.113.157.45",
}

COMMANDS = {
    "web": r"""set -eu
echo CREDIT_WEB_INSPECT_BEGIN
printf 'HOST '; hostname
printf 'LIVE '; stat -c 'mode=%a owner=%U:%G' /home/ubuntu/limbus
printf 'NODE '; node --version
for tool in npm rsync sha256sum mongosh mongodump; do
  if command -v "$tool" >/dev/null 2>&1; then echo "TOOL $tool present"; else echo "TOOL $tool missing"; fi
done
systemctl show nextjs.service -p ActiveState -p SubState -p UnitFileState -p User -p WorkingDirectory --no-pager
if sudo -n nginx -t >/dev/null 2>&1; then echo 'NGINX_CONFIG_TEST ok'; else echo 'NGINX_CONFIG_TEST failed'; fi
nginx_active=$(readlink -f /etc/nginx/sites-enabled/default 2>/dev/null || true)
if test -n "$nginx_active" && test -f "$nginx_active"; then
  echo "NGINX_ACTIVE $nginx_active $(stat -c 'mode=%a owner=%U:%G' "$nginx_active") sha256=$(sha256sum "$nginx_active" | awk '{print $1}')"
  awk '/^[[:space:]]*location([[:space:]=~^]|$)/ { line=$0; sub(/^[[:space:]]*/, "", line); print "NGINX_LOCATION " line }' "$nginx_active"
else
  echo 'NGINX_ACTIVE missing'
fi
unset nginx_active
for unit in nextjs-watchdog.timer nextjs-watchdog.service generation-recovery.timer generation-recovery.service; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    echo "UNIT $unit present enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true) active=$(systemctl is-active "$unit" 2>/dev/null || true)"
  else
    echo "UNIT $unit missing"
  fi
done
if test -f /home/ubuntu/limbus/.next/BUILD_ID; then
  printf 'BUILD '; tr -d '\n' </home/ubuntu/limbus/.next/BUILD_ID; echo
else
  echo 'BUILD missing'
fi
for path in lib/workflow.ts scripts/test-flux2-profiles.ts; do
  if test -f "/home/ubuntu/limbus/$path"; then
    sha256sum "/home/ubuntu/limbus/$path" | sed 's#  # HASH #'
  else
    echo "MISSING /home/ubuntu/limbus/$path"
  fi
done
echo CREDIT_WEB_MANIFEST_BASELINE_BEGIN
for path in \
  app/admin/page.tsx \
  app/api/admin/credits/reconcile/route.ts \
  app/api/admin/stats/route.ts \
  app/api/admin/users/route.ts \
  'app/api/admin/users/[id]/route.ts' \
  'app/api/admin/users/[id]/membership/route.ts' \
  app/api/auth/me/route.ts \
  app/api/generate/route.ts \
  app/api/generate/config/route.ts \
  app/api/generate/quote/route.ts \
  app/api/generate/refund/route.ts \
  app/api/internal/generation-recovery/route.ts \
  app/generate/page.tsx app/history/page.tsx app/mypage/page.tsx \
  components/GenerationPanel.tsx components/Navbar.tsx components/UserDropdown.tsx \
  docs/generation-recovery-worker.md \
  lib/credits.ts lib/credits-engine.ts lib/credits-migration-20260908.ts \
  lib/credits-api-integration.test.ts lib/credits-core-domain.test.ts \
  lib/credits-recovery.integration.test.ts lib/credits-standalone-mongo-20260908.test.ts \
  lib/generate-route.integration.test.ts lib/generation-profile-server.ts \
  lib/generation-recovery-server.ts lib/quota.ts \
  models/CreditOperation.ts models/CreditWallet.ts models/GeneratedImageAccess.ts \
  models/GenerationRequest.ts models/User.ts scripts/check-credit-ui.mjs \
  scripts/credits-db-gate-20260908.ts scripts/credits-nginx-post-gate-20260908.py \
  scripts/generation-recovery-worker.mjs scripts/generation-recovery-worker.test.mjs \
  scripts/test-flux2-profiles.ts; do
  if test -f "/home/ubuntu/limbus/$path"; then
    printf 'SHA256 %s %s\n' "$(sha256sum "/home/ubuntu/limbus/$path" | awk '{print $1}')" "$path"
  elif test -e "/home/ubuntu/limbus/$path"; then
    echo "NONREGULAR - $path"
  else
    echo "MISSING - $path"
  fi
done
echo CREDIT_WEB_MANIFEST_BASELINE_COMPLETE
find /home/ubuntu -maxdepth 1 -type d -name 'limbus-build-*' -printf 'STAGE %f mode=%m owner=%u:%g\n' | sort
df -h /home/ubuntu/limbus | tail -1 | awk '{print "DISK used=" $3 " available=" $4 " percent=" $5}'
echo CREDIT_WEB_INSPECT_COMPLETE
""",
    "lb": r"""set -eu
echo CREDIT_LB_INSPECT_BEGIN
printf 'HOST '; hostname
for root in /home/ubuntu/load-balancer /home/ubuntu/lb /opt/fluction/lb; do
  if test -d "$root"; then echo "ROOT $root $(stat -c 'mode=%a owner=%U:%G' "$root")"; fi
done
for unit in load-balancer.service lb.service; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    echo "UNIT $unit present"
    systemctl show "$unit" -p ActiveState -p SubState -p UnitFileState -p User -p WorkingDirectory --no-pager
  else
    echo "UNIT $unit missing"
  fi
done
for tool in python3 sha256sum rsync; do
  if command -v "$tool" >/dev/null 2>&1; then echo "TOOL $tool present"; else echo "TOOL $tool missing"; fi
done
for path in /home/ubuntu/load-balancer/main.py /home/ubuntu/load-balancer/broker.py /home/ubuntu/lb/main.py /home/ubuntu/lb/broker.py; do
  if test -f "$path"; then sha256sum "$path" | sed 's#  # HASH #'; fi
done
for path in /home/ubuntu/load-balancer/.env /home/ubuntu/lb/.env /etc/fluction/lb.env; do
  if test -f "$path"; then echo "ENV $path $(stat -c 'mode=%a owner=%U:%G' "$path")"; fi
done
echo CREDIT_LB_INSPECT_COMPLETE
""",
    "db": r"""set -eu
echo CREDIT_DB_INSPECT_BEGIN
printf 'HOST '; hostname
for unit in mongod.service mongodb.service mongodb-backup.timer mongodb-backup.service; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    echo "UNIT $unit present enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true) active=$(systemctl is-active "$unit" 2>/dev/null || true)"
  else
    echo "UNIT $unit missing"
  fi
done
for tool in mongosh mongodump mongorestore sha256sum rsync; do
  if command -v "$tool" >/dev/null 2>&1; then echo "TOOL $tool present path=$(command -v "$tool")"; else echo "TOOL $tool missing"; fi
done
if mongorestore --help 2>/dev/null | grep -Fq -- '--dryRun'; then echo 'MONGORESTORE_DRY_RUN supported'; else echo 'MONGORESTORE_DRY_RUN unsupported'; fi
for path in /usr/local/bin/mongodb-backup.sh /usr/local/bin/mongodb-restore.sh /opt/fluction/bin/mongodb-backup.sh /opt/fluction/bin/mongodb-restore.sh; do
  if test -e "$path"; then
    echo "BACKUP_TOOL $path $(stat -c 'mode=%a owner=%U:%G' "$path") lines=$(wc -l <"$path") sha256=$(sha256sum "$path" | awk '{print $1}')"
    if bash -n "$path"; then echo "SCRIPT_CHECK $path syntax=ok"; else echo "SCRIPT_CHECK $path syntax=bad"; fi
    for feature in mongodump mongorestore openssl gpg gzip tar sha256sum flock mktemp MONGODB_URI EnvironmentFile --drop --archive --gzip --symmetric --recipient --passphrase-file --pinentry-mode --decrypt PIPESTATUS 'chmod 600' '.gpg' '.enc'; do
      if grep -Fq -- "$feature" "$path"; then echo "SCRIPT_FEATURE $path $feature=yes"; else echo "SCRIPT_FEATURE $path $feature=no"; fi
    done
    if grep -Eq 'mongodb(\+srv)?://[^$]' "$path"; then echo "SCRIPT_RISK $path literal_mongodb_uri=yes"; else echo "SCRIPT_RISK $path literal_mongodb_uri=no"; fi
    variables=$(grep -oE '\$\{?[A-Z][A-Z0-9_]*' "$path" | sed -E 's/^\$\{?//' | LC_ALL=C sort -u | paste -sd, -)
    echo "SCRIPT_VARIABLE_NAMES $path ${variables:-none}"
    unset variables
    if grep -Eq '(^|[^[:alnum:]_])(rm|find)[[:space:]].*(-delete|-exec[[:space:]]+rm|rm[[:space:]]+-)' "$path"; then echo "SCRIPT_FEATURE $path retention_delete=yes"; else echo "SCRIPT_FEATURE $path retention_delete=no"; fi
  fi
done
for unit in mongodb-backup.timer mongodb-backup.service; do
  if systemctl cat "$unit" >/dev/null 2>&1; then
    unit_text=$(systemctl cat "$unit")
    echo "UNIT_AUDIT $unit lines=$(printf '%s\n' "$unit_text" | wc -l)"
    for feature in EnvironmentFile ExecStart OnCalendar Persistent RandomizedDelaySec; do
      if printf '%s\n' "$unit_text" | grep -Fq -- "$feature"; then echo "UNIT_FEATURE $unit $feature=yes"; else echo "UNIT_FEATURE $unit $feature=no"; fi
    done
    unset unit_text
  fi
done
for root in /var/backups/mongodb /home/ubuntu/backups /opt/fluction/backups; do
  if test -d "$root"; then echo "BACKUP_ROOT $root $(stat -c 'mode=%a owner=%U:%G' "$root")"; fi
done
df -h / | tail -1 | awk '{print "DISK used=" $3 " available=" $4 " percent=" $5}'
echo CREDIT_DB_INSPECT_COMPLETE
""",
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("host", choices=HOSTS)
    parser.add_argument("--username", default="ubuntu")
    parser.add_argument(
        "--known-hosts",
        default=str(pathlib.Path.home() / ".ssh" / "known_hosts"),
    )
    args = parser.parse_args()

    known_hosts = pathlib.Path(args.known_hosts)
    if not known_hosts.is_file():
        raise SystemExit(f"known_hosts file missing: {known_hosts}")

    client = paramiko.SSHClient()
    client.load_host_keys(str(known_hosts))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise SystemExit("FLUCTION_CREDITS_SSH_PASSWORD is required")
    try:
        client.connect(
            HOSTS[args.host],
            username=args.username,
            password=password,
            look_for_keys=False,
            allow_agent=False,
            timeout=10,
            banner_timeout=10,
            auth_timeout=10,
        )
        _stdin, stdout, stderr = client.exec_command(COMMANDS[args.host], timeout=30)
        out = stdout.read().decode("utf-8", errors="replace")
        err = stderr.read().decode("utf-8", errors="replace")
        status = stdout.channel.recv_exit_status()
    finally:
        password = ""
        client.close()

    sys.stdout.write(out)
    if err:
        sys.stderr.write(err)
    return status


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        target = sys.argv[1] if len(sys.argv) > 1 else "unknown"
        print(f"CREDIT_REMOTE_INSPECT_FAILED target={target} error={type(error).__name__}", file=sys.stderr)
        raise SystemExit(1)
