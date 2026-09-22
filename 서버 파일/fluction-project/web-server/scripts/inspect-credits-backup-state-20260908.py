#!/usr/bin/env python3
"""Read-only production backup-state inspection with strict SSH host checking.

The script intentionally reports variable *names* only. It never prints protected
environment values, MongoDB URIs, passphrases, or decrypted backup contents.
"""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


HOST = "100.113.157.45"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")


REMOTE = r'''set -euo pipefail
echo 'SERVICE_STATE'
sudo systemctl show mongodb-backup.service \
  --property=ActiveState \
  --property=SubState \
  --property=Result \
  --property=ExecMainStatus \
  --property=ExecMainStartTimestamp \
  --property=ExecMainExitTimestamp \
  --no-pager

echo 'SCRIPT_REFERENCED_VARIABLE_NAMES'
sudo grep -oE '\$\{?[A-Z][A-Z0-9_]*' /usr/local/bin/mongodb-backup.sh \
  | sed -E 's/^\$\{//; s/^\$//' \
  | LC_ALL=C sort -u

echo 'PROTECTED_ENV_VARIABLE_NAMES'
sudo awk '
  /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/ {
    line=$0
    sub(/^[[:space:]]*/, "", line)
    sub(/^export[[:space:]]+/, "", line)
    sub(/[[:space:]]*=.*/, "", line)
    print line
  }
' /etc/fluction/mongodb-backup.env 2>/dev/null | LC_ALL=C sort -u || true

echo 'LATEST_ENCRYPTED_BACKUPS'
sudo find /var/backups -xdev -maxdepth 6 -type f -name '*.gpg' \
  -printf '%T@\t%TY-%Tm-%TdT%TH:%TM:%TS%Tz\t%s\t%p\n' 2>/dev/null \
  | LC_ALL=C sort -nr \
  | head -n 3 \
  | cut -f2-
'''


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD")
    if not password:
        print("missing FLUCTION_CREDITS_SSH_PASSWORD", file=sys.stderr)
        return 2
    if not KNOWN_HOSTS.is_file():
        print("known_hosts file is unavailable", file=sys.stderr)
        return 2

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
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        status = stdout.channel.recv_exit_status()
        if out:
            sys.stdout.write(out)
        if status != 0:
            print(f"backup inspection failed (exit={status})", file=sys.stderr)
            if err:
                print("remote stderr was suppressed to avoid secret disclosure", file=sys.stderr)
            return 1
        return 0
    except Exception as exc:
        print(f"backup inspection failed ({type(exc).__name__})", file=sys.stderr)
        return 1
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
