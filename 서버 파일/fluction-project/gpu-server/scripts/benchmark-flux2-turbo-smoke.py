#!/usr/bin/env python3
import argparse
import json
import os
import struct
import time
import urllib.parse
import urllib.request
from pathlib import Path

PROMPT = (
    "A lone astronaut walking across a quiet moon valley, Earth above the horizon, "
    "cinematic natural light, realistic spacesuit, detailed gloves, wide composition"
)
SEED = 42
WIDTH = 1280
HEIGHT = 720
LORA = "Flux_2-Turbo-LoRA_comfyui.safetensors"


def request_json(url, *, method="GET", payload=None, headers=None, timeout=30):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    merged = {"Accept": "application/json", **(headers or {})}
    if body is not None:
        merged["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=merged, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.load(response)


def workflow(profile, prefix):
    graph = {
        "1": {"class_type": "UNETLoader", "inputs": {
            "unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {
            "clip_name": "mistral_3_small_flux2_bf16.safetensors",
            "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": PROMPT}},
        "5": {"class_type": "FluxGuidance", "inputs": {"conditioning": ["4", 0], "guidance": 4.0}},
        "6": {"class_type": "EmptyFlux2LatentImage", "inputs": {
            "width": WIDTH, "height": HEIGHT, "batch_size": 1}},
        "7": {"class_type": "Flux2Scheduler", "inputs": {
            "steps": 8 if profile == "turbo" else 28, "width": WIDTH, "height": HEIGHT}},
        "8": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "9": {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED}},
        "10": {"class_type": "BasicGuider", "inputs": {
            "model": ["14" if profile == "turbo" else "1", 0], "conditioning": ["5", 0]}},
        "11": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["9", 0], "guider": ["10", 0], "sampler": ["8", 0],
            "sigmas": ["7", 0], "latent_image": ["6", 0]}},
        "12": {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["3", 0]}},
        "13": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["12", 0]}},
    }
    if profile == "turbo":
        graph["14"] = {"class_type": "LoraLoaderModelOnly", "inputs": {
            "model": ["1", 0], "lora_name": LORA, "strength_model": 1.0}}
    return graph


def assert_idle(comfy_url, lb_url, lb_token):
    lb = request_json(lb_url + "/status", headers={"X-LB-Token": lb_token})
    queue = request_json(comfy_url + "/queue")
    lb_queued = int(lb.get("jobs", {}).get("queued", -1))
    lb_running = int(lb.get("jobs", {}).get("running", -1))
    comfy_running = len(queue.get("queue_running", []))
    comfy_pending = len(queue.get("queue_pending", []))
    print(
        f"IDLE_CHECK lb_queued={lb_queued} lb_running={lb_running} "
        f"comfy_running={comfy_running} comfy_pending={comfy_pending}",
        flush=True,
    )
    if any(value != 0 for value in (lb_queued, lb_running, comfy_running, comfy_pending)):
        raise RuntimeError("service queue is not idle")


def execution_timing(history):
    starts = []
    successes = []
    for message in history.get("status", {}).get("messages", []):
        if not isinstance(message, list) or len(message) != 2 or not isinstance(message[1], dict):
            continue
        timestamp = message[1].get("timestamp")
        if not isinstance(timestamp, (int, float)):
            continue
        if message[0] == "execution_start":
            starts.append(timestamp / 1000)
        elif message[0] == "execution_success":
            successes.append(timestamp / 1000)
    if starts and successes:
        return round(successes[-1] - starts[0], 3)
    return None


def png_dimensions(data):
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError("output is not a valid PNG")
    return struct.unpack(">II", data[16:24])


def run_one(profile, comfy_url, output_dir, lb_url, lb_token, client_id):
    assert_idle(comfy_url, lb_url, lb_token)
    prefix = f"fluction_bench_smoke_{profile}_{int(time.time())}"
    submitted_at = time.time()
    submitted_mono = time.monotonic()
    accepted = request_json(
        comfy_url + "/prompt",
        method="POST",
        payload={"prompt": workflow(profile, prefix), "client_id": client_id},
    )
    prompt_id = accepted["prompt_id"]
    print(f"SUBMITTED profile={profile} prompt_id={prompt_id}", flush=True)
    deadline = time.monotonic() + 600
    history = None
    while time.monotonic() < deadline:
        result = request_json(comfy_url + "/history/" + urllib.parse.quote(prompt_id))
        if prompt_id in result:
            history = result[prompt_id]
            break
        time.sleep(0.5)
    if history is None:
        raise TimeoutError(f"prompt {prompt_id} timed out")
    submit_to_completion = round(time.monotonic() - submitted_mono, 3)
    status = history.get("status", {})
    if status.get("status_str") != "success" or not status.get("completed"):
        raise RuntimeError(f"prompt {prompt_id} failed: {status.get('status_str')}")
    images = history.get("outputs", {}).get("13", {}).get("images", [])
    if len(images) != 1:
        raise RuntimeError(f"prompt {prompt_id} returned {len(images)} images")
    image = images[0]
    query = urllib.parse.urlencode({
        "filename": image["filename"],
        "subfolder": image.get("subfolder", ""),
        "type": image.get("type", "output"),
    })
    with urllib.request.urlopen(comfy_url + "/view?" + query, timeout=60) as response:
        data = response.read()
    dimensions = png_dimensions(data)
    if dimensions != (WIDTH, HEIGHT):
        raise RuntimeError(f"unexpected dimensions {dimensions}")
    submit_to_image = round(time.monotonic() - submitted_mono, 3)
    local_path = output_dir / f"{profile}_seed{SEED}_{WIDTH}x{HEIGHT}.png"
    local_path.write_bytes(data)
    row = {
        "profile": profile,
        "steps": 8 if profile == "turbo" else 28,
        "guidance": 4.0,
        "sampler": "euler",
        "scheduler": "Flux2Scheduler",
        "width": WIDTH,
        "height": HEIGHT,
        "seed": SEED,
        "prompt": PROMPT,
        "prompt_id": prompt_id,
        "submitted_at_epoch": submitted_at,
        "submit_to_completion_seconds": submit_to_completion,
        "submit_to_image_seconds": submit_to_image,
        "comfy_execution_seconds": execution_timing(history),
        "output_bytes": len(data),
        "remote_filename": image["filename"],
        "local_path": str(local_path),
    }
    print(
        f"COMPLETE profile={profile} prompt_id={prompt_id} "
        f"submit_to_completion_seconds={submit_to_completion} submit_to_image_seconds={submit_to_image} "
        f"comfy_seconds={row['comfy_execution_seconds']} bytes={len(data)} path={local_path}",
        flush=True,
    )
    return row


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--comfy-url", default="http://172.141.0.201:8188")
    parser.add_argument("--lb-url", default="http://172.141.0.208:8000")
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()
    lb_token = os.environ.get("LB_SHARED_TOKEN", "")
    if not lb_token:
        raise RuntimeError("LB_SHARED_TOKEN is required")
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=False)
    client_id = f"fluction-turbo-smoke-{int(time.time())}"
    results = []
    for profile in ("turbo", "base-dev"):
        results.append(run_one(profile, args.comfy_url, output_dir, args.lb_url, lb_token, client_id))
    payload = {
        "kind": "FLUX.2-dev Turbo smoke and base comparator",
        "target": args.comfy_url,
        "notes": "Turbo ran first (first LoRA load); base comparator ran second. Direct GPU timing excludes public Web/auth/moderation/quota.",
        "results": results,
    }
    result_path = output_dir / "results.json"
    result_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"SMOKE_COMPLETE results={result_path}", flush=True)


if __name__ == "__main__":
    main()
