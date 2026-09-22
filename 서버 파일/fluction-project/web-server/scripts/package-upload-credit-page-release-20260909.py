#!/usr/bin/env python3
"""Package, upload, and build the frozen Sep09 credit/history overlay."""

from __future__ import annotations

import hashlib
import os
import pathlib
import re
import stat
import sys
import tarfile

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
WEB_ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACT_ROOT = pathlib.Path(r"C:\fluction-credit-page-artifacts-20260909")
OVERLAY = ARTIFACT_ROOT / "fluction-credit-page-overlay-20260909.tar"
REMOTE_PREPARE = "/home/ubuntu/prepare-credit-page-release-20260909.sh"
REMOTE_OVERLAY = "/home/ubuntu/fluction-credit-page-overlay-20260909.tar"
REMOTE_BASELINE = "/home/ubuntu/fluction-credit-page-live-baseline-20260909.txt"
REMOTE_STAGE = "/home/ubuntu/limbus-credit-page-20260909"
REMOTE_BACKUP = "/home/ubuntu/limbus-before-credit-page-20260909"
REMOTE_FAILED = "/home/ubuntu/limbus-failed-credit-page-20260909"
MANIFEST = {
    "app/credit/page.tsx": "4712807d7ec0745d522c5ed1c8b21f66a044d865a89aa434c4d5ee0c8811c37c",
    "app/credit/credit.module.css": "9e119dc575ef6c4a510e4f6d87936a7cee5dba26762802e45c1c9821aa8e1c1a",
    "lib/credit-products.ts": "dab88f41e1ff46d0071d8a33b52cc7d44f5f05ef4932c0f5b250743f51a78ee7",
    "lib/history-credit.ts": "c037824a1b11aff93f0a1b6c0a672c6416e0e2f333ab1196425965d148852335",
    "app/history/page.tsx": "780110d62e4a284883d4a2a9e6c7dafde39b5fff4a76d3ad4fd485ccf8bc8a96",
    "app/api/history/route.ts": "7c5fb36288e32521c3268f154859d3d9bea51dfdffd69213f6baf40d11e363ed",
    "models/Generation.ts": "428b379d2f6150f2dccd6a01010de8444297031a9a7984821d6e41a2d4326419",
    "components/UserDropdown.tsx": "d6531a3a65e792818a9a7d1c4f8b496aba9ede149ad6cdc70769945eca38230e",
    "components/GenerationPanel.tsx": "f8a01239f2fae0570ef67c719a2fc782329604ec65ea35ba059755a978a39b42",
    "app/generate/page.tsx": "1f26412b3e88f0c9510cc1f25f1c6d1ee9b50619ff640a29d1cd2778c38436f9",
    "lib/history-credit.test.ts": "4880f7c61aa35ca7c483c170196b5a8105aad1ffc05820c5375b6970acf1c059",
    "scripts/check-credit-page.mjs": "0d3baa072aaf8aae682050c55a982da6edeb1d07cc50d03691f2b1aef0c2a5fd",
    "scripts/test-history-credit-route.ts": "6b03220b60400bdee19752af40ac2ea694a7a063c674ff44670b5b4f2535725a",
}
INITIAL_LIVE: dict[str, str | None] = {
    "app/credit/page.tsx": None,
    "app/credit/credit.module.css": None,
    "lib/credit-products.ts": None,
    "lib/history-credit.ts": None,
    "app/history/page.tsx": "9b2377373af06aa7242203f1b6f1d18a4a0068b91bad5683b0a85b51afa30f20",
    "app/api/history/route.ts": "fad438daa82a55c05a397803498b7668955e510a103e3bc9041973193801c294",
    "models/Generation.ts": "6e460db7ef7f0ed12a204ee2ba2a71542854eacfe57ccee06ae9ffb8ac7a4f83",
    "components/UserDropdown.tsx": "895ef1ffaf77883cde499b14c63277543ca579d38e915a429a35217ca0577053",
    "components/GenerationPanel.tsx": "ed4b451bfc57847b592568569ab28166041af5d8f38533b259a4f3708b5ea680",
    "app/generate/page.tsx": "7e35b9ee084ca898059f6530d25bcae215fca283ff3b72804279bf3273562972",
    "lib/history-credit.test.ts": None,
    "scripts/check-credit-page.mjs": None,
    "scripts/test-history-credit-route.ts": None,
}
FAILURE_STAGE = "startup"


def sha256(path: pathlib.Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def package() -> None:
    global FAILURE_STAGE
    FAILURE_STAGE = "package"
    if OVERLAY.exists():
        raise RuntimeError("overlay already exists; refusing overwrite")
    ARTIFACT_ROOT.mkdir(parents=False, exist_ok=True)
    for relative, expected in MANIFEST.items():
        source = WEB_ROOT / pathlib.PurePosixPath(relative)
        if not source.is_file() or sha256(source) != expected:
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
    print(f"CREDIT_PAGE_PACKAGE_OK sha256={sha256(OVERLAY)} files={len(MANIFEST)}")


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


def upload_new(sftp: paramiko.SFTPClient, local: pathlib.Path, remote: str, mode: int) -> None:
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
        raise RuntimeError("remote temporary target already exists")
    sftp.put(str(local), temporary)
    sftp.chmod(temporary, mode)
    sftp.rename(temporary, remote)
    current = sftp.lstat(remote)
    if (
        not stat.S_ISREG(current.st_mode)
        or current.st_uid != 1000
        or stat.S_IMODE(current.st_mode) != mode
        or remote_sha256(sftp, remote) != sha256(local)
    ):
        raise RuntimeError("uploaded artifact verification failed")


def upload_build() -> None:
    global FAILURE_STAGE
    FAILURE_STAGE = "validate-local"
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    prepare = WEB_ROOT / "scripts" / "prepare-credit-page-release-20260909.sh"
    for local in (prepare, OVERLAY):
        if not local.is_file():
            raise RuntimeError(f"required local file missing: {local.name}")

    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        FAILURE_STAGE = "connect"
        client.connect(HOST, username=USER, password=password, look_for_keys=False,
                       allow_agent=False, timeout=10, banner_timeout=10, auth_timeout=10)
        sftp = client.open_sftp()
        for path in (REMOTE_STAGE, REMOTE_BACKUP, REMOTE_FAILED, REMOTE_BASELINE):
            try:
                sftp.lstat(path)
            except FileNotFoundError:
                continue
            raise RuntimeError(f"remote release path already exists: {pathlib.PurePosixPath(path).name}")

        FAILURE_STAGE = "upload-artifacts"
        upload_new(sftp, prepare, REMOTE_PREPARE, 0o755)
        upload_new(sftp, OVERLAY, REMOTE_OVERLAY, 0o600)

        FAILURE_STAGE = "snapshot-live"
        snapshot = exec_checked(client, f"bash {REMOTE_PREPARE} snapshot", 60)
        rows = [row for row in snapshot.splitlines() if row]
        if len(rows) != len(MANIFEST):
            raise RuntimeError("live baseline row count mismatch")
        observed: dict[str, str | None] = {}
        for row in rows:
            kind, digest, relative = row.split(" ", 2)
            if kind == "SHA256" and re.fullmatch(r"[0-9a-f]{64}", digest):
                observed[relative] = digest
            elif kind == "MISSING" and digest == "-":
                observed[relative] = None
            else:
                raise RuntimeError("malformed live baseline")
        if observed != INITIAL_LIVE:
            raise RuntimeError("live manifest changed after approved baseline")

        FAILURE_STAGE = "baseline-metadata"
        baseline_bytes = ("\n".join(rows) + "\n").encode("utf-8")
        temporary = REMOTE_BASELINE + ".uploading"
        with sftp.file(temporary, "w") as handle:
            handle.write(baseline_bytes)
        sftp.chmod(temporary, 0o600)
        sftp.rename(temporary, REMOTE_BASELINE)
        sftp.close()

        overlay_hash = sha256(OVERLAY)
        print(f"CREDIT_PAGE_UPLOAD_OK overlay_sha256={overlay_hash} baseline_rows={len(rows)}")
        FAILURE_STAGE = "remote-stage-build"
        exec_checked(client, f"CREDIT_PAGE_OVERLAY_SHA256={overlay_hash} bash {REMOTE_PREPARE} build", 1200)
    finally:
        password = ""
        client.close()


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in {"package", "upload-build"}:
        raise RuntimeError("usage: package-upload-credit-page-release-20260909.py {package|upload-build}")
    if sys.argv[1] == "package":
        package()
    else:
        upload_build()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(
            f"CREDIT_PAGE_RELEASE_FAILED stage={FAILURE_STAGE} error={type(exc).__name__}",
            file=sys.stderr,
        )
        raise SystemExit(1)
