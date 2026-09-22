#!/usr/bin/env python3
import argparse
import json
import os
import statistics
import struct
import time
import urllib.parse
import urllib.request
from pathlib import Path

LORA = "Flux_2-Turbo-LoRA_comfyui.safetensors"
CASES = [
    ("space", 1101, 1280, 720, "A lone astronaut repairing a lunar rover, Earth over the horizon, realistic gloves and tools, cinematic natural light"),
    ("hanok", 1102, 1024, 1024, "비 오는 저녁의 한옥 카페, 처마에서 떨어지는 빗방울, 따뜻한 실내 조명, 사실적인 사진"),
    ("hands", 1103, 1024, 1024, "Close-up documentary photo of two hands shaping wet clay on a pottery wheel, anatomically accurate fingers, soft studio daylight"),
    ("text", 1104, 1280, 720, "Minimalist travel poster for a space museum, bold centered title ORBIT, clean Swiss typography, navy and warm orange"),
    ("people", 1105, 1280, 720, "Four friends of different ages sharing food at an outdoor farmers market, candid documentary photography, distinct natural faces"),
    ("spatial", 1106, 1024, 1024, "A red glass cube behind a blue metal sphere, both reflected in a shallow pool, precise spatial arrangement, product photography"),
    ("korean", 1107, 720, 1280, "서울 골목에서 우산을 든 직장인의 전신 인물 사진, 자연스러운 손, 네온 반사, 세로 구도"),
    ("library", 1108, 1280, 720, "A vast futuristic library inside a greenhouse, layered balconies, readers at different distances, architectural visualization"),
    ("nature", 1109, 1024, 1024, "Macro photograph of a dew-covered dragonfly resting on a fern at sunrise, fine transparent wing detail, shallow depth of field"),
    ("product", 1110, 1280, 720, "Premium studio product photograph of a translucent amber perfume bottle on black stone, accurate reflections, restrained luxury lighting"),
]
WARMUP = ("warmup", 1099, 768, 768, "A simple white ceramic cup on a wooden table in soft window light")
HIGHRES_SMOKE = ("gpu1-highres", 1199, 1280, 1280, "A detailed observatory dome beneath a clear star field, realistic architecture, centered square composition")


def request_json(url, *, method="GET", payload=None, headers=None, timeout=30):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    merged = {"Accept": "application/json", **(headers or {})}
    if body is not None:
        merged["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=merged, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.load(response)


def workflow(profile, prompt, seed, width, height, prefix):
    model_node = "14" if profile == "turbo" else "1"
    graph = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "mistral_3_small_flux2_bf16.safetensors", "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "5": {"class_type": "FluxGuidance", "inputs": {"conditioning": ["4", 0], "guidance": 4.0}},
        "6": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "7": {"class_type": "Flux2Scheduler", "inputs": {"steps": 8 if profile == "turbo" else 28, "width": width, "height": height}},
        "8": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "9": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "10": {"class_type": "BasicGuider", "inputs": {"model": [model_node, 0], "conditioning": ["5", 0]}},
        "11": {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["9", 0], "guider": ["10", 0], "sampler": ["8", 0], "sigmas": ["7", 0], "latent_image": ["6", 0]}},
        "12": {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["3", 0]}},
        "13": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["12", 0]}},
    }
    if profile == "turbo":
        graph["14"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": LORA, "strength_model": 1.0}}
    return graph


def idle_counts(comfy_url, lb_url, lb_token):
    lb = request_json(lb_url + "/status", headers={"X-LB-Token": lb_token})
    queue = request_json(comfy_url + "/queue")
    return {
        "lb_queued": int(lb.get("jobs", {}).get("queued", -1)),
        "lb_running": int(lb.get("jobs", {}).get("running", -1)),
        "comfy_running": len(queue.get("queue_running", [])),
        "comfy_pending": len(queue.get("queue_pending", [])),
    }


def assert_idle(comfy_url, lb_url, lb_token):
    counts = idle_counts(comfy_url, lb_url, lb_token)
    print("IDLE_CHECK " + " ".join(f"{key}={value}" for key, value in counts.items()), flush=True)
    if any(counts.values()):
        raise RuntimeError("service queue is not idle")


def execution_timing(history):
    starts, successes = [], []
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
    return round(successes[-1] - starts[0], 3) if starts and successes else None


def png_dimensions(data):
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError("output is not a valid PNG")
    return struct.unpack(">II", data[16:24])


def run_one(profile, case, comfy_url, output_dir, lb_url, lb_token, client_id, warmup=False):
    name, seed, width, height, prompt = case
    assert_idle(comfy_url, lb_url, lb_token)
    prefix = f"fluction_bench_20260908_{profile}_{name}_{int(time.time())}"
    submitted_epoch = time.time()
    submitted_mono = time.monotonic()
    accepted = request_json(comfy_url + "/prompt", method="POST", payload={"prompt": workflow(profile, prompt, seed, width, height, prefix), "client_id": client_id})
    prompt_id = accepted["prompt_id"]
    print(f"SUBMITTED profile={profile} case={name} prompt_id={prompt_id}", flush=True)
    deadline = time.monotonic() + 900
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
    query = urllib.parse.urlencode({"filename": image["filename"], "subfolder": image.get("subfolder", ""), "type": image.get("type", "output")})
    with urllib.request.urlopen(comfy_url + "/view?" + query, timeout=60) as response:
        data = response.read()
    if png_dimensions(data) != (width, height):
        raise RuntimeError("unexpected output dimensions")
    if len(data) < 50_000:
        raise RuntimeError("output image is unexpectedly small")
    submit_to_image = round(time.monotonic() - submitted_mono, 3)
    filename = f"{profile}_{name}_seed{seed}_{width}x{height}.png"
    local_path = output_dir / filename
    local_path.write_bytes(data)
    row = {
        "profile": profile, "case": name, "warmup": warmup,
        "steps": 8 if profile == "turbo" else 28, "guidance": 4.0,
        "sampler": "euler", "scheduler": "Flux2Scheduler",
        "width": width, "height": height, "seed": seed, "prompt": prompt,
        "prompt_id": prompt_id, "submitted_at_epoch": submitted_epoch,
        "submit_to_completion_seconds": submit_to_completion,
        "submit_to_image_seconds": submit_to_image,
        "comfy_execution_seconds": execution_timing(history),
        "output_bytes": len(data), "remote_filename": image["filename"], "local_path": str(local_path),
    }
    print(f"COMPLETE profile={profile} case={name} prompt_id={prompt_id} submit_to_completion_seconds={submit_to_completion} submit_to_image_seconds={submit_to_image} comfy_seconds={row['comfy_execution_seconds']} bytes={len(data)}", flush=True)
    return row


def summarize(rows):
    result = {}
    for profile in ("base-dev", "turbo"):
        values = [row["comfy_execution_seconds"] for row in rows if row["profile"] == profile and not row["warmup"]]
        if values:
            result[profile] = {"count": len(values), "mean_seconds": round(statistics.mean(values), 3), "median_seconds": round(statistics.median(values), 3), "max_seconds": round(max(values), 3)}
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--comfy-url", default="http://172.141.0.201:8188")
    parser.add_argument("--lb-url", default="http://172.141.0.208:8000")
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--mode", choices=("primary", "turbo-smoke", "turbo-highres-smoke"), default="primary")
    args = parser.parse_args()
    lb_token = os.environ.get("LB_SHARED_TOKEN", "")
    if not lb_token:
        raise RuntimeError("LB_SHARED_TOKEN is required")
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=False)
    client_id = f"fluction-turbo-bench-{int(time.time())}"
    rows = []
    profiles = ("base-dev", "turbo") if args.mode == "primary" else ("turbo",)
    cases = CASES if args.mode == "primary" else ((HIGHRES_SMOKE,) if args.mode == "turbo-highres-smoke" else (CASES[0],))
    for profile in profiles:
        rows.append(run_one(profile, WARMUP, args.comfy_url, output_dir, args.lb_url, lb_token, client_id, warmup=True))
        for case in cases:
            rows.append(run_one(profile, case, args.comfy_url, output_dir, args.lb_url, lb_token, client_id))
    payload = {
        "kind": "FLUX.2-dev base 28-step versus Turbo 8-step direct-GPU benchmark",
        "target": args.comfy_url, "mode": args.mode,
        "notes": "Each profile has an excluded warmup. Timings are direct GPU; they exclude public Web authentication, moderation, quota, and UI.",
        "summary": summarize(rows), "results": rows,
    }
    result_path = output_dir / "results.json"
    result_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"BENCHMARK_COMPLETE results={result_path}", flush=True)


if __name__ == "__main__":
    main()
