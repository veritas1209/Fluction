#!/usr/bin/env python3
"""Upload the frozen credit web overlay and build an isolated Web stage."""

from __future__ import annotations

import hashlib
import os
import pathlib
import re
import sys
import tarfile

import paramiko


HOST = "100.111.72.3"
REMOTE_SCRIPT = "/home/ubuntu/prepare-credits-stage-20260908.sh"
REMOTE_OVERLAY = "/home/ubuntu/fluction-credits-web-overlay-20260908.tar"
REMOTE_BASELINE = "/home/ubuntu/fluction-credits-live-baseline-20260908.txt"
REMOTE_STAGE = "/home/ubuntu/limbus-build-credits-20260908"


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def remote_sha256(sftp: paramiko.SFTPClient, path: str) -> str:
    digest = hashlib.sha256()
    with sftp.file(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def exec_checked(client: paramiko.SSHClient, command: str, timeout: int) -> str:
    _stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
    output = stdout.read().decode("utf-8", errors="replace")
    error = stderr.read().decode("utf-8", errors="replace")
    status = stdout.channel.recv_exit_status()
    if output:
        sys.stdout.write(output)
    if error:
        sys.stderr.write(error)
    if status != 0:
        raise RuntimeError(f"remote command failed with status {status}")
    return output


def main() -> int:
    script_dir = pathlib.Path(__file__).resolve().parent
    local_script = script_dir / "prepare-credits-stage-20260908.sh"
    local_overlay = script_dir.parent / "fluction-credits-web-overlay-20260908.tar"
    initial_baseline = script_dir / "credits-web-initial-live-baseline-20260908.txt"
    known_hosts = pathlib.Path.home() / ".ssh" / "known_hosts"
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    for path in (local_script, local_overlay, initial_baseline, known_hosts):
        if not path.is_file():
            raise RuntimeError(f"required local file missing: {path.name}")
    overlay_hash = sha256(local_overlay)
    with tarfile.open(local_overlay, "r") as archive:
        members = archive.getmembers()
    if not members or any(not member.isfile() for member in members):
        raise RuntimeError("overlay must contain regular files only")
    expected_baseline_rows = len(members)

    client = paramiko.SSHClient()
    client.load_host_keys(str(known_hosts))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(
            HOST,
            username="ubuntu",
            password=password,
            look_for_keys=False,
            allow_agent=False,
            timeout=10,
            banner_timeout=10,
            auth_timeout=10,
        )
        sftp = client.open_sftp()
        try:
            sftp.lstat(REMOTE_STAGE)
        except FileNotFoundError:
            pass
        else:
            raise RuntimeError("remote stage already exists")
        for remote in (REMOTE_BASELINE,):
            try:
                sftp.lstat(remote)
            except FileNotFoundError:
                continue
            raise RuntimeError(f"remote target already exists: {pathlib.PurePosixPath(remote).name}")

        uploads = ((local_script, REMOTE_SCRIPT, 0o755), (local_overlay, REMOTE_OVERLAY, 0o600))
        for local, remote, mode in uploads:
            try:
                existing = sftp.lstat(remote)
            except FileNotFoundError:
                existing = None
            if existing is not None:
                if existing.st_uid != 1000 or remote_sha256(sftp, remote) != sha256(local):
                    raise RuntimeError(f"remote existing upload does not match: {pathlib.PurePosixPath(remote).name}")
                continue
            temporary = remote + ".uploading"
            try:
                sftp.lstat(temporary)
            except FileNotFoundError:
                pass
            else:
                raise RuntimeError(f"remote temporary target already exists: {pathlib.PurePosixPath(temporary).name}")
            sftp.put(str(local), temporary)
            sftp.chmod(temporary, mode)
            sftp.rename(temporary, remote)

        snapshot = exec_checked(client, f"bash {REMOTE_SCRIPT} snapshot", 60)
        rows = [line for line in snapshot.splitlines() if line]
        if len(rows) != expected_baseline_rows or any(
            re.fullmatch(r"(?:SHA256 [0-9a-f]{64}|MISSING -) [A-Za-z0-9._/\[\]-]+", row) is None
            for row in rows
        ):
            raise RuntimeError("live baseline output failed strict validation")
        initial_rows = [line for line in initial_baseline.read_text(encoding="utf-8").splitlines() if line]
        initial_by_path = {line.split(" ", 2)[2]: line for line in initial_rows}
        fresh_by_path = {line.split(" ", 2)[2]: line for line in rows}
        if len(initial_by_path) != expected_baseline_rows or fresh_by_path != initial_by_path:
            raise RuntimeError("live targets changed since the initial read-only baseline")
        baseline_temp = REMOTE_BASELINE + ".uploading"
        try:
            stale = sftp.lstat(baseline_temp)
        except FileNotFoundError:
            stale = None
        if stale is not None:
            if stale.st_uid != 1000 or stale.st_size > 16_384:
                raise RuntimeError("refusing unexpected baseline temporary file")
            sftp.remove(baseline_temp)
        with sftp.file(baseline_temp, "w") as handle:
            handle.write(("\n".join(rows) + "\n").encode("utf-8"))
        sftp.chmod(baseline_temp, 0o600)
        sftp.rename(baseline_temp, REMOTE_BASELINE)
        sftp.close()

        print(f"CREDIT_STAGE_UPLOAD_OK overlay_sha256={overlay_hash} baseline_rows={len(rows)}")
        exec_checked(
            client,
            f"CREDITS_OVERLAY_SHA256={overlay_hash} bash {REMOTE_SCRIPT} build",
            1200,
        )
    finally:
        password = ""
        client.close()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"CREDIT_STAGE_UPLOAD_FAILED target=web error={type(error).__name__}", file=sys.stderr)
        raise SystemExit(1)
