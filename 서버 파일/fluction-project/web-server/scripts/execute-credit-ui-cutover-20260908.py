#!/usr/bin/env python3
"""Run one explicitly selected, reviewed UI-only cutover phase over strict SSH."""

from __future__ import annotations

import os
import pathlib
import sys

import paramiko


HOST = "100.111.72.3"
USER = "ubuntu"
KNOWN_HOSTS = pathlib.Path(r"C:\Users\hajin\.ssh\known_hosts")
REMOTE = "/home/ubuntu/deploy-credit-ui-release-20260908.sh"
OVERLAY_SHA256 = "f1a003361b1b717398885b9b5789381ee2ba44a43b812d7511326e4c64c48175"
COMMANDS = {
    "preflight": f"CREDIT_UI_OVERLAY_SHA256={OVERLAY_SHA256} bash {REMOTE} preflight",
    "drain-only": (
        "sudo -n env -u LB_URL -u LOAD_BALANCER_URL -u LB_SHARED_TOKEN "
        "node --env-file=/etc/fluction/web.env --env-file=/home/ubuntu/limbus/.env.local "
        "/home/ubuntu/verify-credits-lb-drain-20260908.mjs"
    ),
    "gate-on": (
        "sudo -n env CREDIT_UI_CUTOVER_CONFIRM=ENABLE_UI_GENERATE_POST_GATE_20260908 "
        f"bash {REMOTE} gate-on"
    ),
    "stop-after-drain": (
        "sudo -n env CREDIT_UI_DRAIN_CONFIRM=UI_LB_QUEUE_RUNNING_ACTIVE_ZERO_20260908 "
        f"bash {REMOTE} stop-web-after-drain"
    ),
    "swap-start": (
        "sudo -n env CREDIT_UI_SWAP_CONFIRM=SWAP_CREDIT_UI_WEB_20260908 "
        f"bash {REMOTE} swap-start-web"
    ),
    "gate-off": (
        "sudo -n env CREDIT_UI_CUTOVER_CONFIRM=DISABLE_UI_GENERATE_POST_GATE_20260908 "
        f"bash {REMOTE} gate-off"
    ),
    "rollback": (
        "sudo -n env CREDIT_UI_ROLLBACK_CONFIRM=ROLLBACK_CREDIT_UI_SOURCE_ONLY_20260908 "
        f"bash {REMOTE} rollback-source-keep-gate"
    ),
}


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in COMMANDS:
        raise RuntimeError(f"usage: {pathlib.Path(sys.argv[0]).name} {{{'|'.join(COMMANDS)}}}")
    password = os.environ.get("FLUCTION_CREDITS_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("FLUCTION_CREDITS_SSH_PASSWORD is required")
    client = paramiko.SSHClient()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(HOST, username=USER, password=password, look_for_keys=False,
                       allow_agent=False, timeout=10, banner_timeout=10, auth_timeout=10)
        _stdin, stdout, stderr = client.exec_command(COMMANDS[sys.argv[1]], timeout=180)
        output = stdout.read().decode("utf-8", "replace")
        error = stderr.read().decode("utf-8", "replace")
        status = stdout.channel.recv_exit_status()
        if output:
            sys.stdout.write(output)
        if error:
            sys.stderr.write(error)
        if status != 0:
            raise RuntimeError(f"remote phase failed with status {status}")
        print(f"CREDIT_UI_PHASE_OK mode={sys.argv[1]}")
        return 0
    except Exception as exc:
        print(f"CREDIT_UI_PHASE_FAILED mode={sys.argv[1]} error={type(exc).__name__}", file=sys.stderr)
        return 1
    finally:
        password = ""
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
