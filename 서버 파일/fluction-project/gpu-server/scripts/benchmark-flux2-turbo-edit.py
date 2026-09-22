#!/usr/bin/env python3
import argparse
import importlib.util
import json
import os
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

LORA = "Flux_2-Turbo-LoRA_comfyui.safetensors"
PROMPT = "Transform the reference into a cinematic watercolor illustration while preserving the astronaut, lunar rover, pose, and wide composition"
SEED = 1201
WIDTH = 1280
HEIGHT = 720


def load_helpers(path):
    spec = importlib.util.spec_from_file_location("flux2_benchmark_helpers", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def upload_reference(comfy_url, image_path):
    boundary = "----fluction" + uuid.uuid4().hex
    filename = image_path.name
    data = image_path.read_bytes()
    body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{filename}\"\r\n"
        "Content-Type: image/png\r\n\r\n"
    ).encode("utf-8") + data + f"\r\n--{boundary}--\r\n".encode("ascii")
    request = urllib.request.Request(
        comfy_url + "/upload/image", data=body, method="POST",
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        result = json.load(response)
    if not result.get("name"):
        raise RuntimeError("reference upload did not return a name")
    return result["name"]


def workflow(profile, reference_name, prefix):
    model_node = "18" if profile == "turbo" else "1"
    graph = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "mistral_3_small_flux2_bf16.safetensors", "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae.safetensors"}},
        "4": {"class_type": "LoadImage", "inputs": {"image": reference_name}},
        "5": {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": ["4", 0], "upscale_method": "area", "megapixels": 1.0, "resolution_steps": 1}},
        "6": {"class_type": "VAEEncode", "inputs": {"pixels": ["5", 0], "vae": ["3", 0]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": PROMPT}},
        "8": {"class_type": "FluxGuidance", "inputs": {"conditioning": ["7", 0], "guidance": 4.0}},
        "9": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["8", 0], "latent": ["6", 0]}},
        "10": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": WIDTH, "height": HEIGHT, "batch_size": 1}},
        "11": {"class_type": "Flux2Scheduler", "inputs": {"steps": 8 if profile == "turbo" else 28, "width": WIDTH, "height": HEIGHT}},
        "12": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "13": {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED}},
        "14": {"class_type": "BasicGuider", "inputs": {"model": [model_node, 0], "conditioning": ["9", 0]}},
        "15": {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["13", 0], "guider": ["14", 0], "sampler": ["12", 0], "sigmas": ["11", 0], "latent_image": ["10", 0]}},
        "16": {"class_type": "VAEDecode", "inputs": {"samples": ["15", 0], "vae": ["3", 0]}},
        "17": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["16", 0]}},
    }
    if profile == "turbo":
        graph["18"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": LORA, "strength_model": 1.0}}
    return graph


def run_one(profile, reference_name, args, output_dir, lb_token, helper):
    helper.assert_idle(args.comfy_url, args.lb_url, lb_token)
    prefix = f"fluction_bench_20260908_edit_{profile}_{int(time.time())}"
    start_epoch = time.time()
    start_mono = time.monotonic()
    accepted = helper.request_json(args.comfy_url + "/prompt", method="POST", payload={"prompt": workflow(profile, reference_name, prefix), "client_id": args.client_id})
    prompt_id = accepted["prompt_id"]
    print(f"SUBMITTED profile={profile} case=edit prompt_id={prompt_id}", flush=True)
    deadline = time.monotonic() + 900
    history = None
    while time.monotonic() < deadline:
        result = helper.request_json(args.comfy_url + "/history/" + urllib.parse.quote(prompt_id))
        if prompt_id in result:
            history = result[prompt_id]
            break
        time.sleep(0.5)
    if history is None:
        raise TimeoutError("edit prompt timed out")
    completed = round(time.monotonic() - start_mono, 3)
    status = history.get("status", {})
    if status.get("status_str") != "success" or not status.get("completed"):
        raise RuntimeError(f"edit prompt failed: {status.get('status_str')}")
    images = history.get("outputs", {}).get("17", {}).get("images", [])
    if len(images) != 1:
        raise RuntimeError("edit did not return exactly one image")
    image = images[0]
    query = urllib.parse.urlencode({"filename": image["filename"], "subfolder": image.get("subfolder", ""), "type": image.get("type", "output")})
    with urllib.request.urlopen(args.comfy_url + "/view?" + query, timeout=60) as response:
        data = response.read()
    if helper.png_dimensions(data) != (WIDTH, HEIGHT) or len(data) < 50_000:
        raise RuntimeError("invalid edit PNG")
    image_elapsed = round(time.monotonic() - start_mono, 3)
    path = output_dir / f"{profile}_edit_seed{SEED}_{WIDTH}x{HEIGHT}.png"
    path.write_bytes(data)
    row = {"profile": profile, "mode": "edit", "steps": 8 if profile == "turbo" else 28, "guidance": 4.0, "sampler": "euler", "scheduler": "Flux2Scheduler", "width": WIDTH, "height": HEIGHT, "seed": SEED, "prompt": PROMPT, "prompt_id": prompt_id, "submitted_at_epoch": start_epoch, "submit_to_completion_seconds": completed, "submit_to_image_seconds": image_elapsed, "comfy_execution_seconds": helper.execution_timing(history), "output_bytes": len(data), "remote_filename": image["filename"], "local_path": str(path)}
    print(f"COMPLETE profile={profile} case=edit prompt_id={prompt_id} submit_to_completion_seconds={completed} submit_to_image_seconds={image_elapsed} comfy_seconds={row['comfy_execution_seconds']} bytes={len(data)}", flush=True)
    return row


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--comfy-url", default="http://172.141.0.201:8188")
    parser.add_argument("--lb-url", default="http://172.141.0.208:8000")
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--reference", required=True)
    parser.add_argument("--helper", default="/home/ubuntu/benchmark-flux2-turbo.py")
    parser.add_argument("--client-id", default=f"fluction-turbo-edit-{int(time.time())}")
    args = parser.parse_args()
    token = os.environ.get("LB_SHARED_TOKEN", "")
    if not token:
        raise RuntimeError("LB_SHARED_TOKEN is required")
    helper = load_helpers(args.helper)
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=False)
    reference = Path(args.reference).resolve()
    if helper.png_dimensions(reference.read_bytes()) != (WIDTH, HEIGHT):
        raise RuntimeError("unexpected reference dimensions")
    helper.assert_idle(args.comfy_url, args.lb_url, token)
    reference_name = upload_reference(args.comfy_url, reference)
    rows = [run_one(profile, reference_name, args, output_dir, token, helper) for profile in ("base-dev", "turbo")]
    payload = {"kind": "FLUX.2-dev base versus Turbo reference-image edit pair", "target": args.comfy_url, "reference": str(reference), "notes": "Direct GPU timings exclude public Web authentication, moderation, quota, and UI.", "results": rows}
    path = output_dir / "results.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"EDIT_BENCHMARK_COMPLETE results={path}", flush=True)


if __name__ == "__main__":
    main()
