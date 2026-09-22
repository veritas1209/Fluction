#!/usr/bin/env python3
"""Atomically gate only POST /api/generate on the reviewed Nginx config."""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import stat
import sys
import tempfile


ACTIVE = pathlib.Path("/etc/nginx/sites-available/default")
RATE = pathlib.Path("/etc/nginx/conf.d/rate-limit.conf")
STATE_DIR = pathlib.Path("/var/lib/fluction-moderation-category-deploy-20260909")
BACKUP = STATE_DIR / "nginx-default.pre-moderation-category"
STATE = STATE_DIR / "nginx-gate-state.json"
EXPECTED_DEFAULT = "bcb27f059c5a824d06c2b144358343e9f9da2333a0df4f476c3e7cd5460dafc1"
EXPECTED_RATE = "2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa"
CONFIRM = "CHANGE_MODERATION_CATEGORY_EXACT_GENERATE_POST_GATE_20260909"
NEEDLE = "location = /api/generate {"
INSERTION = "\n        if ($request_method = POST) { return 503; }"


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: pathlib.Path, data: bytes, mode: int) -> None:
    descriptor, temporary_name = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    temporary = pathlib.Path(temporary_name)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, mode)
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        temporary.unlink(missing_ok=True)


def gated(original: bytes) -> bytes:
    text = original.decode("utf-8")
    if text.count(NEEDLE) != 1:
        raise RuntimeError("expected one exact generate location")
    if INSERTION.strip() in text:
        raise RuntimeError("POST gate already appears in baseline")
    return text.replace(NEEDLE, NEEDLE + INSERTION, 1).encode("utf-8")


def load_state() -> dict[str, str]:
    value = json.loads(STATE.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise RuntimeError("invalid state")
    return value


def enable() -> None:
    current = ACTIVE.read_bytes()
    if digest(current) != EXPECTED_DEFAULT or digest(RATE.read_bytes()) != EXPECTED_RATE:
        raise RuntimeError("Nginx hashes differ from reviewed baseline")
    changed = gated(current)
    STATE_DIR.mkdir(mode=0o700, parents=False, exist_ok=True)
    os.chmod(STATE_DIR, 0o700)
    if BACKUP.exists() or STATE.exists():
        raise RuntimeError("moderation-category gate state already exists")
    state = {
        "preSha256": digest(current),
        "maintenanceSha256": digest(changed),
        "rateSha256": EXPECTED_RATE,
    }
    with BACKUP.open("xb") as handle:
        handle.write(current)
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(BACKUP, 0o600)
    with STATE.open("x", encoding="utf-8") as handle:
        json.dump(state, handle, separators=(",", ":"))
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(STATE, 0o600)
    directory = os.open(STATE_DIR, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
    atomic_write(ACTIVE, changed, stat.S_IMODE(ACTIVE.stat().st_mode))
    print(f"MODERATION_CATEGORY_GATE_INSTALLED maintenance_sha256={digest(changed)}")


def disable() -> None:
    state = load_state()
    current = ACTIVE.read_bytes()
    if digest(current) == state.get("preSha256"):
        print(f"MODERATION_CATEGORY_GATE_ALREADY_REMOVED restored_sha256={digest(current)}")
        return
    if digest(current) != state.get("maintenanceSha256"):
        raise RuntimeError("refusing to overwrite changed maintenance config")
    original = BACKUP.read_bytes()
    if digest(original) != EXPECTED_DEFAULT or digest(original) != state.get("preSha256"):
        raise RuntimeError("gate backup mismatch")
    if digest(RATE.read_bytes()) != EXPECTED_RATE:
        raise RuntimeError("rate-limit config changed")
    atomic_write(ACTIVE, original, stat.S_IMODE(ACTIVE.stat().st_mode))
    print(f"MODERATION_CATEGORY_GATE_REMOVED restored_sha256={digest(original)}")


def reenable() -> None:
    state = load_state()
    original = BACKUP.read_bytes()
    if digest(RATE.read_bytes()) != EXPECTED_RATE:
        raise RuntimeError("rate-limit config changed")
    if digest(original) != EXPECTED_DEFAULT or digest(ACTIVE.read_bytes()) != EXPECTED_DEFAULT:
        raise RuntimeError("cannot re-enable gate from changed config")
    changed = gated(original)
    if digest(changed) != state.get("maintenanceSha256"):
        raise RuntimeError("maintenance state mismatch")
    atomic_write(ACTIVE, changed, stat.S_IMODE(ACTIVE.stat().st_mode))
    print(f"MODERATION_CATEGORY_GATE_REENABLED maintenance_sha256={digest(changed)}")


def main() -> int:
    if os.geteuid() != 0:
        raise RuntimeError("must run as root")
    if os.environ.get("MODERATION_CATEGORY_NGINX_GATE_CONFIRM") != CONFIRM:
        raise RuntimeError("exact confirmation is required")
    if len(sys.argv) != 2 or sys.argv[1] not in {"enable", "disable", "reenable"}:
        raise RuntimeError("usage: moderation-category-nginx-post-gate-20260909.py {enable|disable|reenable}")
    {"enable": enable, "disable": disable, "reenable": reenable}[sys.argv[1]]()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"MODERATION_CATEGORY_GATE_FAILED error={type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
