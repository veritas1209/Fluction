#!/usr/bin/env python3
"""Capture exactly two non-secret live UI source files for local diff review."""

from __future__ import annotations

import hashlib
import os
import pathlib
import sys

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
LIVE_ROOT = "/home/ubuntu/limbus"
LOCAL_ROOT = pathlib.Path(r"C:\fluction-credit-ui-live-baseline-20260908")
FILES = (
    "app/generate/page.tsx",
    "components/GenerationPanel.tsx",
)
MAX_SOURCE_BYTES = 2 * 1024 * 1024


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> int:
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    if LOCAL_ROOT.exists():
        raise RuntimeError("local baseline path already exists; refusing overwrite")
    if not KNOWN_HOSTS.is_file():
        raise RuntimeError("known_hosts is unavailable")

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
        sftp = client.open_sftp()
        captured: list[tuple[str, str, bytes]] = []
        for relative in FILES:
            remote = f"{LIVE_ROOT}/{relative}"
            attributes = sftp.stat(remote)
            if attributes.st_size <= 0 or attributes.st_size > MAX_SOURCE_BYTES:
                raise RuntimeError(f"unexpected source size: {relative}")
            with sftp.file(remote, "rb") as handle:
                data = handle.read()
            if len(data) != attributes.st_size:
                raise RuntimeError(f"short source read: {relative}")
            captured.append((relative, digest(data), data))
        sftp.close()

        LOCAL_ROOT.mkdir(parents=False)
        for relative, sha256, data in captured:
            target = LOCAL_ROOT / pathlib.PurePosixPath(relative)
            target.parent.mkdir(parents=True, exist_ok=True)
            temporary = target.with_suffix(target.suffix + ".capturing")
            with temporary.open("xb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            temporary.replace(target)
            print(f"UI_LIVE_BASELINE sha256={sha256} path={relative}")
        print(f"UI_LIVE_BASELINE_COMPLETE root={LOCAL_ROOT} files={len(captured)}")
        return 0
    except Exception as exc:
        print(f"UI_LIVE_BASELINE_FAILED error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
