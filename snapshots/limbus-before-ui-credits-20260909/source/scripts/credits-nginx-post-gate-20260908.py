#!/usr/bin/env python3
"""Install/remove an exact POST /api/generate maintenance gate."""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import stat
import sys
import tempfile


ACTIVE = pathlib.Path('/etc/nginx/sites-available/default')
STATE_DIR = pathlib.Path('/var/lib/fluction-credit-deploy-20260908')
BACKUP = STATE_DIR / 'nginx-default.pre-credit'
STATE = STATE_DIR / 'nginx-gate-state.json'
EXPECTED_PRE_HASH = '6637154b6ce0f324f8bd93dc3cf9f54d3016eb565502fee869b6c95b23da3171'
CONFIRM = 'CHANGE_EXACT_GENERATE_POST_GATE_20260908'


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: pathlib.Path, data: bytes, mode: int) -> None:
    descriptor, temporary = tempfile.mkstemp(prefix=path.name + '.', dir=path.parent)
    try:
        with os.fdopen(descriptor, 'wb') as handle:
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
    except Exception:
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
        raise


def clone_generate_block(text: str) -> str:
    matches = list(re.finditer(r'(?m)^(?P<indent>[ \t]*)location[ \t]+/api/generate[ \t]*\{', text))
    if len(matches) != 1 or re.search(r'(?m)^\s*location\s+=\s+/api/generate\s*\{', text):
        raise RuntimeError('expected one ungated /api/generate location')
    match = matches[0]
    depth = 0
    end = -1
    for index in range(match.start(), len(text)):
        if text[index] == '{':
            depth += 1
        elif text[index] == '}':
            depth -= 1
            if depth == 0:
                end = index + 1
                break
    if end < 0:
        raise RuntimeError('unterminated /api/generate location')
    block = text[match.start():end]
    first_line_end = block.index('\n') + 1
    exact_header = re.sub(
        r'location[ \t]+/api/generate',
        'location = /api/generate',
        block[:first_line_end],
        count=1,
    )
    gate = match.group('indent') + '    if ($request_method = POST) { return 503; }\n'
    exact_block = exact_header + gate + block[first_line_end:]
    return text[:match.start()] + exact_block + '\n\n' + text[match.start():]


def enable() -> None:
    current = ACTIVE.read_bytes()
    if digest(current) != EXPECTED_PRE_HASH:
        raise RuntimeError('active Nginx hash differs from inspected baseline')
    STATE_DIR.mkdir(mode=0o700, parents=False, exist_ok=True)
    os.chmod(STATE_DIR, 0o700)
    if BACKUP.exists() or STATE.exists():
        raise RuntimeError('maintenance gate state already exists')
    changed = clone_generate_block(current.decode('utf-8')).encode('utf-8')
    state = {'preSha256': digest(current), 'maintenanceSha256': digest(changed)}
    with BACKUP.open('xb') as handle:
        handle.write(current)
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(BACKUP, 0o600)
    with STATE.open('x', encoding='utf-8') as handle:
        json.dump(state, handle, separators=(',', ':'))
        handle.write('\n')
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(STATE, 0o600)
    directory = os.open(STATE_DIR, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
    atomic_write(ACTIVE, changed, stat.S_IMODE(ACTIVE.stat().st_mode))
    print(f"CREDIT_NGINX_GATE_INSTALLED pre_sha256={state['preSha256']} maintenance_sha256={state['maintenanceSha256']}")


def disable() -> None:
    state = json.loads(STATE.read_text(encoding='utf-8'))
    current = ACTIVE.read_bytes()
    current_hash = digest(current)
    if current_hash == state.get('preSha256'):
        print(f"CREDIT_NGINX_GATE_ALREADY_REMOVED restored_sha256={current_hash}")
        return
    if current_hash != state.get('maintenanceSha256'):
        raise RuntimeError('refusing to overwrite changed maintenance config')
    original = BACKUP.read_bytes()
    if digest(original) != state.get('preSha256') or digest(original) != EXPECTED_PRE_HASH:
        raise RuntimeError('maintenance backup hash mismatch')
    atomic_write(ACTIVE, original, stat.S_IMODE(ACTIVE.stat().st_mode))
    print(f"CREDIT_NGINX_GATE_REMOVED restored_sha256={digest(original)}")


def main() -> int:
    if os.geteuid() != 0:
        raise RuntimeError('must run as root')
    if os.environ.get('CREDITS_NGINX_GATE_CONFIRM') != CONFIRM:
        raise RuntimeError('exact Nginx gate confirmation is required')
    if len(sys.argv) != 2 or sys.argv[1] not in {'enable', 'disable'}:
        raise RuntimeError('usage: credits-nginx-post-gate-20260908.py {enable|disable}')
    if sys.argv[1] == 'enable':
        enable()
    else:
        disable()
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f'CREDIT_NGINX_GATE_FAILED error={type(error).__name__}', file=sys.stderr)
        raise SystemExit(1)
