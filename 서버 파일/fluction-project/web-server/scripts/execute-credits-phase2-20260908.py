#!/usr/bin/env python3
"""Execute reviewed credit cutover gates on fixed, pinned hosts."""

from __future__ import annotations

import argparse
import hashlib
import os
import pathlib
import sys
import urllib.error
import urllib.request

import paramiko


HOSTS = {"web": "100.111.72.3", "db": "100.113.157.45"}
WEB_OVERLAY_SHA = "12c8d0366d14bb49702b4f2e16d51e4b5a4dcf932dd720b9521eb287777bfaa1"
PUBLIC_GENERATE = "https://web-server.tail3bc5b7.ts.net/api/generate"
EXISTING_BACKUP_ID = "userdb_20260908_080411.gz.gpg"
EXISTING_BACKUP_SHA = "3c18295b1dbb988ce184d5ed5883c66f919411325e9836aff8979120a7bf9506"
EXISTING_BACKUP_SIZE = 4562462
DB_VERIFIER_SHA = "e975375b02d15323e8ba352ce184eba979754d03b91bc681d800bc8c06689e06"


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def connect(target: str, password: str) -> paramiko.SSHClient:
    client = paramiko.SSHClient()
    client.load_host_keys(str(pathlib.Path.home() / ".ssh" / "known_hosts"))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    client.connect(
        HOSTS[target], username="ubuntu", password=password,
        look_for_keys=False, allow_agent=False, timeout=10,
        banner_timeout=10, auth_timeout=10,
    )
    return client


def run(client: paramiko.SSHClient, command: str, timeout: int = 120) -> str:
    _stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
    output = stdout.read().decode("utf-8", errors="replace")
    error = stderr.read().decode("utf-8", errors="replace")
    status = stdout.channel.recv_exit_status()
    if output:
        sys.stdout.write(output)
    if error:
        sys.stderr.write(error)
    if status != 0:
        raise RuntimeError(f"remote command status {status}")
    return output


def upload_exact(client: paramiko.SSHClient, local: pathlib.Path, remote: str, mode: int) -> None:
    sftp = client.open_sftp()
    temporary = remote + ".uploading"
    try:
        for candidate in (remote, temporary):
            try:
                existing = sftp.lstat(candidate)
            except FileNotFoundError:
                continue
            if candidate == remote and existing.st_uid == 1000:
                digest = hashlib.sha256()
                with sftp.file(remote, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                        digest.update(chunk)
                if digest.hexdigest() == sha256(local):
                    print(f"CREDIT_TOOL_ALREADY_PRESENT name={local.name} sha256={digest.hexdigest()}")
                    return
                previous = remote + ".previous"
                try:
                    sftp.lstat(previous)
                except FileNotFoundError:
                    pass
                else:
                    raise RuntimeError(f"remote prior-tool backup exists: {pathlib.PurePosixPath(previous).name}")
                sftp.put(str(local), temporary)
                sftp.chmod(temporary, mode)
                sftp.rename(remote, previous)
                sftp.rename(temporary, remote)
                print(f"CREDIT_TOOL_UPDATED name={local.name} sha256={sha256(local)} prior_preserved=yes")
                return
            raise RuntimeError(f"remote target exists: {pathlib.PurePosixPath(candidate).name}")
        sftp.put(str(local), temporary)
        sftp.chmod(temporary, mode)
        sftp.rename(temporary, remote)
        print(f"CREDIT_TOOL_UPLOADED name={local.name} sha256={sha256(local)}")
    finally:
        sftp.close()


def upload_tools(password: str) -> None:
    scripts = pathlib.Path(__file__).resolve().parent
    web = connect("web", password)
    db = connect("db", password)
    try:
        upload_exact(web, scripts / "cutover-credits-web-20260908.sh", "/home/ubuntu/cutover-credits-web-20260908.sh", 0o700)
        upload_exact(web, scripts / "verify-credits-lb-drain-20260908.mjs", "/home/ubuntu/verify-credits-lb-drain-20260908.mjs", 0o600)
        upload_exact(db, scripts / "verify-credits-backup-dryrun-20260908.sh", "/home/ubuntu/verify-credits-backup-dryrun-20260908.sh", 0o700)
    finally:
        web.close()
        db.close()


def external_503() -> None:
    request = urllib.request.Request(
        PUBLIC_GENERATE,
        data=b"{}",
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        urllib.request.urlopen(request, timeout=15)
    except urllib.error.HTTPError as error:
        if error.code == 503:
            print("CREDIT_EXTERNAL_POST_GATE_VERIFIED status=503")
            return
        raise RuntimeError(f"external gate returned HTTP {error.code}") from None
    raise RuntimeError("external gate unexpectedly accepted POST")


def web_action(password: str, mode: str) -> None:
    commands = {
        "web-preflight": f"CREDITS_OVERLAY_SHA256={WEB_OVERLAY_SHA} bash /home/ubuntu/cutover-credits-web-20260908.sh preflight",
        "web-gate-on": "sudo -n env CREDITS_CUTOVER_CONFIRM=ENABLE_GENERATE_POST_GATE_20260908 bash /home/ubuntu/cutover-credits-web-20260908.sh gate-on",
        "web-drain": "cd /home/ubuntu/limbus && sudo -n env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN node --env-file=/etc/fluction/web.env --env-file=.env.local /home/ubuntu/verify-credits-lb-drain-20260908.mjs",
        "web-stop": "sudo -n env CREDITS_DRAIN_CONFIRM=LB_QUEUE_RUNNING_ACTIVE_ZERO_20260908 bash /home/ubuntu/cutover-credits-web-20260908.sh stop-web-after-drain",
    }
    client = connect("web", password)
    try:
        run(client, commands[mode], timeout=180)
    finally:
        client.close()
    if mode == "web-gate-on":
        external_503()


def db_backup_verify(password: str) -> None:
    command = r"""sudo -n bash -lc '
set -euo pipefail
test "$(systemctl is-active mongodb-backup.service 2>/dev/null || true)" = inactive
test "$(sha256sum /usr/local/bin/mongodb-backup.sh | awk "{print \$1}")" = 62fca654694f550f5c4b33edcfe75ff7109189149fd9dc8ac3a880dccaf0646f
marker=$(mktemp /tmp/fluction-credit-backup-start.XXXXXX)
trap "rm -f -- \"$marker\"" EXIT
touch "$marker"
env_file=$(systemctl show mongodb-backup.service -p EnvironmentFiles --value | awk "{print \$1}")
test -f "$env_file"
test "$(stat -c %u "$env_file")" -eq 0
test "$(stat -c %a "$env_file")" = 600
set -a
source "$env_file"
set +a
: "${MONGODB_URI:?}"
uri_without_query=${MONGODB_URI%%\?*}
DB_NAME=${uri_without_query##*/}
[[ "$DB_NAME" =~ ^[A-Za-z0-9_-]{1,63}$ ]]
before_users=$(mongosh "$MONGODB_URI" --quiet --eval "db.users.countDocuments({})")
test "$before_users" = 25
systemctl start mongodb-backup.service
test "$(systemctl show mongodb-backup.service -p Result --value)" = success
mapfile -t backups < <(find /var/backups/mongodb -type f -name "*.gpg" -newer "$marker" -print)
test "${#backups[@]}" -eq 1
backup=${backups[0]}
backup_sha=$(sha256sum "$backup" | awk "{print \$1}")
CREDITS_BACKUP_VERIFY_CONFIRM=VERIFY_ENCRYPTED_BACKUP_DRYRUN_20260908 \
CREDITS_BACKUP_ENV_FILE="$env_file" \
bash /home/ubuntu/verify-credits-backup-dryrun-20260908.sh "$backup" "$backup_sha" "$DB_NAME" 25
after_users=$(mongosh "$MONGODB_URI" --quiet --eval "db.users.countDocuments({})")
test "$after_users" = 25
printf "CREDIT_DB_BACKUP_PHASE_OK backup_id=%s sha256=%s users_before=25 users_after=25\n" "$(basename -- "$backup")" "$backup_sha"
'"""
    client = connect("db", password)
    try:
        run(client, command, timeout=900)
    finally:
        client.close()


def db_verify_existing(password: str) -> None:
    command = rf"""sudo -n bash -lc '
set -euo pipefail
readonly backup=/var/backups/mongodb/{EXISTING_BACKUP_ID}
readonly expected_sha={EXISTING_BACKUP_SHA}
readonly expected_size={EXISTING_BACKUP_SIZE}
readonly verifier=/home/ubuntu/verify-credits-backup-dryrun-20260908.sh
readonly key_file=/etc/mongodb-backup.key
readonly max_age=3600
test "$(systemctl is-active mongodb-backup.service 2>/dev/null || true)" = inactive
test "$(systemctl show mongodb-backup.service -p Result --value)" = success
test "$(sha256sum "$verifier" | awk "{{print \$1}}")" = {DB_VERIFIER_SHA}
test "$(realpath -e -- "$backup")" = "$backup"
test "$(stat -c %u "$backup")" -eq 0
test "$(stat -c %a "$backup")" = 600
test "$(stat -c %s "$backup")" -eq "$expected_size"
age=$(( $(date +%s) - $(stat -c %Y "$backup") ))
test "$age" -ge 0 && test "$age" -le "$max_age"
test "$(sha256sum "$backup" | awk "{{print \$1}}")" = "$expected_sha"
env_file=$(systemctl show mongodb-backup.service -p EnvironmentFiles --value | awk "{{print \$1}}")
test "$env_file" = /etc/fluction/mongodb-backup.env
test "$(realpath -e -- "$env_file")" = /etc/fluction/mongodb-backup.env
test "$(stat -c %u "$env_file")" -eq 0
test "$(stat -c %a "$env_file")" = 600
test "$(realpath -e -- "$key_file")" = "$key_file"
test "$(stat -c %u "$key_file")" -eq 0
test "$(stat -c %a "$key_file")" = 400
before_listing=$(find /var/backups/mongodb -maxdepth 1 -type f -printf "%f:%s:%T@\n" | sort | sha256sum | awk "{{print \$1}}")
set -a
source "$env_file"
set +a
: "${{MONGODB_URI:?}}"
uri_without_query=${{MONGODB_URI%%\?*}}
DB_NAME=${{uri_without_query##*/}}
test "$DB_NAME" = userdb
before_users=$(mongosh "$MONGODB_URI" --quiet --eval "db.users.countDocuments({{}})")
test "$before_users" = 25
KEY_FILE="$key_file" \
CREDITS_BACKUP_VERIFY_CONFIRM=VERIFY_ENCRYPTED_BACKUP_DRYRUN_20260908 \
CREDITS_BACKUP_ENV_FILE="$env_file" \
CREDITS_BACKUP_MAX_AGE_SECONDS="$max_age" \
bash "$verifier" "$backup" "$expected_sha" userdb 25
after_users=$(mongosh "$MONGODB_URI" --quiet --eval "db.users.countDocuments({{}})")
test "$after_users" = 25
after_listing=$(find /var/backups/mongodb -maxdepth 1 -type f -printf "%f:%s:%T@\n" | sort | sha256sum | awk "{{print \$1}}")
test "$before_listing" = "$after_listing"
test "$(systemctl is-active mongodb-backup.service 2>/dev/null || true)" = inactive
printf "CREDIT_DB_EXISTING_BACKUP_OK backup_id=%s sha256=%s size=%s users_before=25 users_after=25 backup_service_started=no restore=dry-run-only\n" \
  "$(basename -- "$backup")" "$expected_sha" "$expected_size"
'"""
    client = connect("db", password)
    try:
        run(client, command, timeout=900)
    finally:
        client.close()

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["upload-tools", "web-preflight", "web-gate-on", "web-drain", "web-stop", "db-backup-verify", "db-verify-existing"])
    args = parser.parse_args()
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    try:
        if args.mode == "upload-tools": upload_tools(password)
        elif args.mode == "db-backup-verify": db_backup_verify(password)
        elif args.mode == "db-verify-existing": db_verify_existing(password)
        else: web_action(password, args.mode)
    finally:
        password = ""
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"CREDIT_PHASE2_FAILED error={type(error).__name__}", file=sys.stderr)
        raise SystemExit(1)
