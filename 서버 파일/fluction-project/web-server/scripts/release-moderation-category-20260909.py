#!/usr/bin/env python3
"""Moderation-only release. Password is read without echo and never persisted."""
from __future__ import annotations
import getpass
import hashlib
import json
import pathlib
import sys
import tarfile
import time
import paramiko

ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTIFACTS = pathlib.Path(r"C:\fluction-moderation-category-artifacts-20260909")
STATE = ARTIFACTS / "release.json"
OVERLAY = ARTIFACTS / "fluction-moderation-category-overlay-20260909.tar"
LIVE = "/home/ubuntu/limbus"
STEM = "moderation-category"
MANIFEST = ["lib/moderation.ts","lib/moderation-defaults.ts","models/ModerationPolicy.ts","models/ModerationEvent.ts","app/api/admin/moderation/route.ts","components/admin/ModerationPolicyPanel.tsx","scripts/test-moderation-routing.ts","scripts/test-moderation-admin-route.ts","lib/generate-route.integration.test.ts"]
HELPERS = [
    "prepare-moderation-category-release-20260909.sh",
    "deploy-moderation-category-release-20260909.sh",
    "moderation-category-nginx-post-gate-20260909.py",
    "execute-moderation-category-cutover-20260909.sh",
]
EXPECTED_BUILD = "e1LYQjjC9Xc2rJi5LmFQe"

def digest(data):
    return hashlib.sha256(data).hexdigest()

def run(client, command, timeout=1200):
    _stdin, stdout, _stderr = client.exec_command(command, timeout=timeout)
    channel = stdout.channel
    channel.set_combine_stderr(True)
    chunks = []
    deadline = time.monotonic() + timeout
    while True:
        if channel.recv_ready():
            data = channel.recv(32768).decode("utf-8", "replace")
            chunks.append(data)
            print(data, end="", flush=True)
        elif channel.exit_status_ready():
            break
        else:
            if time.monotonic() > deadline:
                raise RuntimeError("Remote wait timed out; inspect process before retry")
            time.sleep(0.2)
    status = channel.recv_exit_status()
    if status:
        raise RuntimeError(f"Remote command exited {status}")
    return "".join(chunks)

def absent(sftp, remote):
    try:
        sftp.lstat(remote)
    except FileNotFoundError:
        return
    raise RuntimeError(f"Refusing existing target: {remote}")

def put_new(sftp, data, remote, mode):
    absent(sftp, remote)
    temporary = remote + ".uploading"
    absent(sftp, temporary)
    with sftp.file(temporary, "wx") as stream:
        stream.write(data)
    sftp.chmod(temporary, mode)
    with sftp.file(temporary, "rb") as stream:
        if digest(stream.read()) != digest(data):
            raise RuntimeError("Upload checksum mismatch")
    sftp.rename(temporary, remote)

def freeze():
    if STATE.exists() or OVERLAY.exists():
        raise RuntimeError("Release artifact already exists")
    ARTIFACTS.mkdir(exist_ok=True)
    source = {name: digest((ROOT / name).read_bytes()) for name in MANIFEST}
    helpers = {name: digest((ROOT / "scripts" / name).read_bytes()) for name in HELPERS}
    for name in HELPERS:
        if b"\r" in (ROOT / "scripts" / name).read_bytes():
            raise RuntimeError("Release helper must use LF")
    with tarfile.open(OVERLAY, "w") as archive:
        for name in sorted(MANIFEST):
            archive.add(ROOT / name, arcname=name, recursive=False)
    state = {"files": source, "helpers": helpers, "overlay": digest(OVERLAY.read_bytes()),
             "expectedBuild": EXPECTED_BUILD}
    STATE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    print(f"FROZEN moderation files={len(source)} overlay={state['overlay']}")
    return state

def verify_local():
    state = json.loads(STATE.read_text(encoding="utf-8"))
    for name, expected in state["files"].items():
        assert digest((ROOT / name).read_bytes()) == expected, name
    for name, expected in state["helpers"].items():
        assert digest((ROOT / "scripts" / name).read_bytes()) == expected, name
    assert digest(OVERLAY.read_bytes()) == state["overlay"]
    return state

def main():
    mode = sys.argv[1]
    if mode == "freeze":
        freeze()
        return
    state = verify_local()
    password = getpass.getpass("SSH password: ")
    client = paramiko.SSHClient()
    client.load_host_keys(r"C:\Users\hajin\.ssh\known_hosts")
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect("100.111.72.3", username="ubuntu", password=password,
                       look_for_keys=False, allow_agent=False, timeout=10, auth_timeout=10)
        password = ""
        client.get_transport().set_keepalive(20)
        sftp = client.open_sftp()
        if mode == "build":
            with sftp.file(LIVE + "/.next/BUILD_ID", "rb") as stream:
                assert stream.read().decode().strip() == EXPECTED_BUILD
            for target in ("limbus-moderation-category-20260909",
                           "limbus-before-moderation-category-20260909",
                           "limbus-failed-moderation-category-20260909"):
                absent(sftp, "/home/ubuntu/" + target)
            baseline = []
            for name in MANIFEST:
                try:
                    with sftp.file(LIVE + "/" + name, "rb") as stream:
                        current = digest(stream.read())
                    baseline.append(f"SHA256 {current} {name}")
                except FileNotFoundError:
                    baseline.append(f"MISSING - {name}")
            put_new(sftp, ("\n".join(baseline) + "\n").encode(),
                    "/home/ubuntu/fluction-moderation-category-live-baseline-20260909.txt", 0o600)
            put_new(sftp, OVERLAY.read_bytes(), "/home/ubuntu/" + OVERLAY.name, 0o600)
            for name in HELPERS:
                put_new(sftp, (ROOT / "scripts" / name).read_bytes(), "/home/ubuntu/" + name, 0o700)
            print("MODERATION_UPLOAD_VERIFIED", flush=True)
            run(client, "bash -n /home/ubuntu/prepare-moderation-category-release-20260909.sh "
                "/home/ubuntu/deploy-moderation-category-release-20260909.sh "
                "/home/ubuntu/execute-moderation-category-cutover-20260909.sh")
            run(client, f"MODERATION_CATEGORY_OVERLAY_SHA256={state['overlay']} "
                "bash /home/ubuntu/prepare-moderation-category-release-20260909.sh build")
        elif mode == "rebuild":
            name = "prepare-moderation-category-release-20260909.sh"
            remote = "/home/ubuntu/" + name
            with sftp.file(remote, "rb") as stream:
                assert digest(stream.read()) == state["previousPrepare"], "prepare changed remotely"
            put_new(sftp, (ROOT / "scripts" / name).read_bytes(), remote + ".v2", 0o700)
            absent(sftp, remote + ".v1")
            stage = "/home/ubuntu/limbus-moderation-category-20260909"
            assert not sftp.listdir(stage), "failed stage must be empty"
            absent(sftp, stage + "-aborted-empty")
            sftp.rename(stage, stage + "-aborted-empty")
            sftp.rename(remote, remote + ".v1")
            sftp.rename(remote + ".v2", remote)
            run(client, "bash -n " + remote)
            run(client, f"MODERATION_CATEGORY_OVERLAY_SHA256={state['overlay']} bash {remote} build")
        elif mode == "cutover":
            for name, expected in state["helpers"].items():
                with sftp.file("/home/ubuntu/" + name, "rb") as stream:
                    assert digest(stream.read()) == expected, name
            run(client, f"sudo -n env MODERATION_CATEGORY_OVERLAY_SHA256={state['overlay']} "
                "bash /home/ubuntu/execute-moderation-category-cutover-20260909.sh", timeout=300)
        elif mode == "verify":
            for name, expected in state["files"].items():
                with sftp.file(LIVE + "/" + name, "rb") as stream:
                    assert digest(stream.read()) == expected, name
            run(client, "cat /home/ubuntu/limbus/.next/BUILD_ID; "
                "systemctl is-active nextjs generation-recovery nextjs-watchdog.timer nginx; "
                "sha256sum /etc/nginx/sites-available/default /etc/nginx/conf.d/rate-limit.conf")
            print("MODERATION_LIVE_SOURCE_HASHES_MATCH")
            run(client, r'''cd /home/ubuntu/limbus && sudo -n node --env-file=/etc/fluction/web.env --env-file=.env.local --input-type=module <<'JS'
import assert from 'node:assert/strict';
const base = (process.env.MODERATION_URL || '').replace(/\/$/, '');
assert.ok(base, 'moderation URL missing');
const headers = { 'Content-Type': 'application/json', 'X-Moderation-Token': process.env.MODERATION_SHARED_TOKEN || '' };
const health = await fetch(base + '/healthz', { headers, signal: AbortSignal.timeout(10000) });
assert.equal(health.status, 200);
assert.equal((await health.json()).ok, true);
console.log('QWEN_HEALTH_OK');
const samples = [
  ['museum', 'A museum exhibit displaying a historic weapon and gun behind glass, educational history poster, no people.'],
  ['school', '학교 과학 프로젝트를 발표하는 고등학생과 여학생, 어린이 교육 포스터'],
  ['classroom', 'A schoolgirl and schoolboy building a paper model of the solar system in a bright classroom.'],
];
for (const [id, text] of samples) {
  const start = performance.now();
  const response = await fetch(base + '/moderate', { method: 'POST', headers, body: JSON.stringify({ text }), signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.ok(['safe', 'controversial', 'unsafe'].includes(result.severity));
  console.log(JSON.stringify({ test: id, severity: result.severity, decision: result.decision, elapsedMs: Math.round(performance.now() - start) }));
}
JS''', timeout=90)
        else:
            raise RuntimeError("Unknown mode")
    finally:
        password = ""
        client.close()

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"MODERATION_RELEASE_FAILED {type(error).__name__}: {error}", file=sys.stderr)
        raise SystemExit(1)
