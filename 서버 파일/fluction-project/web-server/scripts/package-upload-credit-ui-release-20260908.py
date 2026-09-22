#!/usr/bin/env python3
"""Freeze, upload, and build the reviewed three-file UI-only overlay."""

from __future__ import annotations

import hashlib
import os
import pathlib
import re
import stat
import sys
import tarfile
import tempfile

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
WEB_ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACT_ROOT = pathlib.Path(r"C:\fluction-credit-ui-artifacts-20260908")
OVERLAY = ARTIFACT_ROOT / "fluction-credit-ui-overlay-20260908.tar"
MANIFEST = (
    "app/generate/page.tsx",
    "components/GenerationPanel.tsx",
    "scripts/check-credit-ui.mjs",
)
HASH_ENV = (
    "CREDIT_UI_PAGE_SHA256",
    "CREDIT_UI_PANEL_SHA256",
    "CREDIT_UI_TEST_SHA256",
)
INITIAL_LIVE = {
    "app/generate/page.tsx": "5338bf7149f66b92414f35300d31a23d6949a68e6e7e23b82841fe919861dd7e",
    "components/GenerationPanel.tsx": "c0e3cffb7cf5d2f937477bd8e24f16a2afd936bd371755fd7334fee7c233af73",
}
REMOTE_PREPARE = "/home/ubuntu/prepare-credit-ui-release-20260908.sh"
REMOTE_DEPLOY = "/home/ubuntu/deploy-credit-ui-release-20260908.sh"
REMOTE_GATE = "/home/ubuntu/credit-ui-nginx-post-gate-20260908.py"
REMOTE_OVERLAY = "/home/ubuntu/fluction-credit-ui-overlay-20260908.tar"
REMOTE_BASELINE = "/home/ubuntu/fluction-credit-ui-live-baseline-20260908.txt"
REMOTE_STAGE = "/home/ubuntu/limbus-ui-credits-20260908"
REMOTE_BACKUP = "/home/ubuntu/limbus-before-ui-credits-20260908"
REMOTE_FAILED = "/home/ubuntu/limbus-failed-ui-credits-20260908"


def sha256(path: pathlib.Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def expected_hashes() -> dict[str, str]:
    result: dict[str, str] = {}
    for relative, variable in zip(MANIFEST, HASH_ENV, strict=True):
        value = os.environ.get(variable, "")
        if re.fullmatch(r"[0-9a-f]{64}", value) is None:
            raise RuntimeError(f"{variable} exact hash is required")
        result[relative] = value
    return result


def package() -> None:
    hashes = expected_hashes()
    if OVERLAY.exists():
        raise RuntimeError("overlay already exists; refusing overwrite")
    ARTIFACT_ROOT.mkdir(parents=False, exist_ok=True)
    for relative in MANIFEST:
        source = WEB_ROOT / pathlib.PurePosixPath(relative)
        if not source.is_file() or sha256(source) != hashes[relative]:
            raise RuntimeError(f"source hash mismatch: {relative}")
    temporary = OVERLAY.with_suffix(".tar.packaging")
    with tarfile.open(temporary, "w", format=tarfile.PAX_FORMAT) as archive:
        for relative in sorted(MANIFEST):
            source = WEB_ROOT / pathlib.PurePosixPath(relative)
            info = archive.gettarinfo(str(source), arcname=relative)
            if not info.isfile():
                raise RuntimeError("overlay source is not regular")
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            info.mtime = 0
            info.mode = 0o644
            with source.open("rb") as handle:
                archive.addfile(info, handle)
    temporary.replace(OVERLAY)
    print(f"CREDIT_UI_PACKAGE_OK sha256={sha256(OVERLAY)} files={len(MANIFEST)} path={OVERLAY}")


def exec_checked(client: paramiko.SSHClient, command: str, timeout: int) -> str:
    _stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
    output = stdout.read().decode("utf-8", "replace")
    error = stderr.read().decode("utf-8", "replace")
    status = stdout.channel.recv_exit_status()
    if output:
        sys.stdout.write(output)
    if status != 0:
        if error:
            print("remote stderr suppressed", file=sys.stderr)
        raise RuntimeError(f"remote command failed with status {status}")
    return output


def remote_sha256(sftp: paramiko.SFTPClient, path: str) -> str:
    value = hashlib.sha256()
    with sftp.file(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def upload_build() -> None:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    scripts = WEB_ROOT / "scripts"
    uploads = (
        (scripts / "prepare-credit-ui-release-20260908.sh", REMOTE_PREPARE, 0o755),
        (scripts / "deploy-credit-ui-release-20260908.sh", REMOTE_DEPLOY, 0o755),
        (scripts / "credit-ui-nginx-post-gate-20260908.py", REMOTE_GATE, 0o755),
        (OVERLAY, REMOTE_OVERLAY, 0o600),
    )
    for local, _remote, _mode in uploads:
        if not local.is_file():
            raise RuntimeError(f"required local file missing: {local.name}")

    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(HOST, username=USER, password=password, look_for_keys=False,
                       allow_agent=False, timeout=10, banner_timeout=10, auth_timeout=10)
        sftp = client.open_sftp()
        for path in (REMOTE_STAGE, REMOTE_BACKUP, REMOTE_FAILED, REMOTE_BASELINE):
            try:
                sftp.lstat(path)
            except FileNotFoundError:
                continue
            raise RuntimeError(f"remote target already exists: {pathlib.PurePosixPath(path).name}")
        for local, remote, mode in uploads:
            try:
                existing = sftp.lstat(remote)
            except FileNotFoundError:
                existing = None
            else:
                if (
                    not stat.S_ISREG(existing.st_mode)
                    or existing.st_uid != 1000
                    or stat.S_IMODE(existing.st_mode) != mode
                    or remote_sha256(sftp, remote) != sha256(local)
                ):
                    raise RuntimeError(f"remote upload target mismatch: {pathlib.PurePosixPath(remote).name}")
                continue
            temporary = remote + ".uploading"
            try:
                stale = sftp.lstat(temporary)
            except FileNotFoundError:
                stale = None
            else:
                if not stat.S_ISREG(stale.st_mode) or stale.st_uid != 1000 or stale.st_size != 0:
                    raise RuntimeError("remote temporary target is not an owned empty file")
                sftp.remove(temporary)
            sftp.put(str(local), temporary)
            sftp.chmod(temporary, mode)
            sftp.rename(temporary, remote)
            if remote_sha256(sftp, remote) != sha256(local):
                raise RuntimeError("remote upload hash mismatch")

        snapshot = exec_checked(client, f"bash {REMOTE_PREPARE} snapshot", 60)
        rows = [row for row in snapshot.splitlines() if row]
        if len(rows) != len(MANIFEST):
            raise RuntimeError("live baseline row count mismatch")
        by_path = {row.split(" ", 2)[2]: row.split(" ", 2)[1] for row in rows}
        if set(by_path) != set(MANIFEST):
            raise RuntimeError("live baseline manifest mismatch")
        for relative, expected in INITIAL_LIVE.items():
            if by_path.get(relative) != expected:
                raise RuntimeError(f"live UI source changed before stage: {relative}")
        temporary = REMOTE_BASELINE + ".uploading"
        try:
            stale = sftp.lstat(temporary)
        except FileNotFoundError:
            stale = None
        if stale is not None:
            if not stat.S_ISREG(stale.st_mode) or stale.st_uid != 1000 or stale.st_size != 0:
                raise RuntimeError("baseline temporary target is not an owned empty file")
            sftp.remove(temporary)
        with sftp.file(temporary, "w") as handle:
            handle.write(("\n".join(rows) + "\n").encode("utf-8"))
        sftp.chmod(temporary, 0o600)
        sftp.rename(temporary, REMOTE_BASELINE)
        sftp.close()

        overlay_hash = sha256(OVERLAY)
        print(f"CREDIT_UI_UPLOAD_OK overlay_sha256={overlay_hash} baseline_rows={len(rows)}")
        exec_checked(client, f"CREDIT_UI_OVERLAY_SHA256={overlay_hash} bash {REMOTE_PREPARE} build", 1200)
    finally:
        password = ""
        client.close()


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in {"package", "upload-build"}:
        raise RuntimeError("usage: package-upload-credit-ui-release-20260908.py {package|upload-build}")
    if sys.argv[1] == "package":
        package()
    else:
        upload_build()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"CREDIT_UI_RELEASE_FAILED error={type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
