import asyncio
import hmac
import json
import os
import re
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse, Response
from pydantic import BaseModel, Field

from broker import IdempotencyConflictError, Job, MiniBroker, QueueFullError
from flux3_pipeline import engine_for, execute_pipeline, validate_payload, PipelineModerationError

AI_PAUSE_FILE = Path(os.getenv('AI_PAUSE_FILE', "/etc/fluction/ai-paused"))
GPU_CONFIG_PATH = Path(os.getenv("GPU_CONFIG_PATH", "/etc/fluction/gpu-nodes.json"))
GPU_SERVERS_ENV = os.getenv(
    "GPU_SERVERS",
    "gpu-a-0=http://127.0.0.1:8188,gpu-a-1=http://127.0.0.1:8189",
)
LB_SHARED_TOKEN = os.getenv("LB_SHARED_TOKEN", "")
QUEUE_MAX_SIZE = int(os.getenv("QUEUE_MAX_SIZE", "100"))
REQUEST_TIMEOUT_SECONDS = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "330"))
GENERATION_TIMEOUT_SECONDS = float(os.getenv("GENERATION_TIMEOUT_SECONDS", "300"))
HEALTH_INTERVAL_SECONDS = float(os.getenv("HEALTH_INTERVAL_SECONDS", "10"))
BROKER_PATH = Path(os.getenv("BROKER_PATH", "/var/lib/fluction-lb/broker.db"))
JOB_RETENTION_SECONDS = max(3600, int(os.getenv("JOB_RETENTION_SECONDS", "86400")))
PROMPT_MAX_BYTES = max(1024, int(os.getenv("PROMPT_MAX_BYTES", "2097152")))
ASSET_DIR = Path(os.getenv("ASSET_DIR", "/var/lib/fluction-lb/uploads"))
ASSET_MAX_BYTES = max(1024, int(os.getenv("ASSET_MAX_BYTES", "16777216")))
ASSET_RETENTION_SECONDS = max(600, int(os.getenv("ASSET_RETENTION_SECONDS", "3600")))
FLUX3_SYSTEM_PROMPTS_PATH = Path(__file__).with_name('flux3-system-prompts.json')
NODE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
JOB_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
ASSET_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
REQUEST_KEY_PATTERN = re.compile(r"^[a-f0-9]{64}$")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


@dataclass
class GPUNode:
    id: str
    url: str
    enabled: bool = True
    max_concurrency: int = 1
    labels: dict[str, str] = field(default_factory=dict)
    active: int = 0
    healthy: bool = False
    last_error: str | None = None
    last_health_at: float | None = None
    last_assigned_at: float = 0


class GenerateRequest(BaseModel):
    prompt: dict[str, Any]
    priority: int = Field(default=0, ge=0, le=100)
    assets: list[str] = Field(default_factory=list, max_length=10)
    idempotency_key: str | None = Field(default=None, min_length=64, max_length=64)
    request_fingerprint: str | None = Field(default=None, min_length=64, max_length=64)


nodes: dict[str, GPUNode] = {}
broker = MiniBroker(BROKER_PATH)
waiters: dict[str, asyncio.Future] = {}
scheduler_lock = asyncio.Lock()
dispatch_lock = asyncio.Lock()
health_task: asyncio.Task | None = None
metrics = {
    "requests_total": 0,
    "completed_total": 0,
    "failed_total": 0,
    "timed_out_total": 0,
    "rejected_total": 0,
}


def authorize(token: str | None) -> None:
    if len(LB_SHARED_TOKEN) < 32:
        raise HTTPException(status_code=503, detail="Service authentication is not configured")
    if not (token and hmac.compare_digest(token, LB_SHARED_TOKEN)):
        raise HTTPException(status_code=401, detail="Unauthorized")


def asset_path(asset_id: str) -> Path:
    if not ASSET_ID_PATTERN.fullmatch(asset_id):
        raise ValueError("Invalid asset id")
    return ASSET_DIR / f"{asset_id}.png"


def delete_assets(asset_ids: list[str]) -> None:
    for asset_id in asset_ids:
        try:
            asset_path(asset_id).unlink(missing_ok=True)
        except (OSError, ValueError):
            pass


def prune_assets(older_than: float) -> int:
    deleted = 0
    if not ASSET_DIR.exists():
        return deleted
    for candidate in ASSET_DIR.glob("*.png"):
        try:
            if candidate.stat().st_mtime < older_than:
                candidate.unlink()
                deleted += 1
        except OSError:
            continue
    return deleted


def asset_storage_bytes() -> int:
    if not ASSET_DIR.exists():
        return 0
    total = 0
    for candidate in ASSET_DIR.glob("*.png"):
        try:
            total += candidate.stat().st_size
        except OSError:
            continue
    return total


def load_node_definitions() -> list[dict[str, Any]]:
    if GPU_CONFIG_PATH.exists():
        with GPU_CONFIG_PATH.open("r", encoding="utf-8") as config_file:
            data = json.load(config_file)
        definitions = data.get("nodes", [])
        if not isinstance(definitions, list):
            raise ValueError("gpu-nodes.json: nodes must be a list")
        return definitions

    definitions: list[dict[str, Any]] = []
    for entry in GPU_SERVERS_ENV.split(","):
        if not entry.strip():
            continue
        if "=" not in entry:
            raise ValueError("GPU_SERVERS entries must use id=url")
        node_id, url = entry.split("=", 1)
        definitions.append({"id": node_id.strip(), "url": url.strip()})
    return definitions


async def reload_nodes() -> None:
    try:
        definitions = load_node_definitions()
        parsed: dict[str, dict[str, Any]] = {}
        for raw in definitions:
            node_id = str(raw.get("id", "")).strip()
            url = str(raw.get("url", "")).strip().rstrip("/")
            if not NODE_ID_PATTERN.fullmatch(node_id):
                raise ValueError(f"invalid GPU node id: {node_id!r}")
            if not (url.startswith("http://") or url.startswith("https://")):
                raise ValueError(f"invalid GPU node URL: {url!r}")
            parsed[node_id] = {
                "url": url,
                "enabled": bool(raw.get("enabled", True)),
                "max_concurrency": max(1, min(8, int(raw.get("max_concurrency", 1)))),
                "labels": {
                    str(key): str(value)
                    for key, value in dict(raw.get("labels", {})).items()
                },
            }

        async with scheduler_lock:
            for node_id, definition in parsed.items():
                current = nodes.get(node_id)
                if current is None:
                    nodes[node_id] = GPUNode(id=node_id, **definition)
                    continue
                # 실행 중인 작업의 이미지 조회 경로가 바뀌지 않도록 idle일 때 URL을 갱신한다.
                if current.active == 0:
                    current.url = definition["url"]
                current.enabled = definition["enabled"]
                current.max_concurrency = definition["max_concurrency"]
                current.labels = definition["labels"]

            for node_id in list(nodes):
                if node_id in parsed:
                    continue
                if nodes[node_id].active == 0:
                    del nodes[node_id]
                else:
                    nodes[node_id].enabled = False
    except Exception as error:
        # 잘못된 설정이 배포되어도 기존 노드를 유지한다.
        print(json.dumps({
            "event": "gpu_config_reload_failed",
            "error": str(error),
        }, ensure_ascii=False), flush=True)


async def probe_node(client: httpx.AsyncClient, node: GPUNode) -> None:
    try:
        response = await client.get(f"{node.url}/system_stats")
        response.raise_for_status()
        node.healthy = True
        node.last_error = None
    except Exception as error:
        node.healthy = False
        node.last_error = type(error).__name__
    finally:
        node.last_health_at = time.time()


async def refresh_health() -> None:
    async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.0)) as client:
        await asyncio.gather(
            *(probe_node(client, node) for node in list(nodes.values()) if node.enabled),
            return_exceptions=True,
        )


async def health_loop() -> None:
    while True:
        await reload_nodes()
        await refresh_health()
        await asyncio.to_thread(
            broker.prune, time.time() - JOB_RETENTION_SECONDS
        )
        await asyncio.to_thread(
            prune_assets, time.time() - ASSET_RETENTION_SECONDS
        )
        await dispatch_queue()
        await asyncio.sleep(HEALTH_INTERVAL_SECONDS)


def pick_node(exclude: set[str] | None = None) -> GPUNode | None:
    available = [
        node for node in nodes.values()
        if node.enabled and node.healthy and node.active < node.max_concurrency and node.id not in (exclude or set())
    ]
    if not available:
        return None
    return min(
        available,
        key=lambda node: (
            node.active / node.max_concurrency,
            node.last_assigned_at,
            node.id,
        ),
    )


def replace_asset_placeholders(
    value: Any,
    replacements: dict[str, str],
) -> tuple[Any, set[str]]:
    used: set[str] = set()
    if isinstance(value, str):
        if value in replacements:
            used.add(value)
            return replacements[value], used
        return value, used
    if isinstance(value, list):
        result: list[Any] = []
        for item in value:
            replaced, item_used = replace_asset_placeholders(item, replacements)
            result.append(replaced)
            used.update(item_used)
        return result, used
    if isinstance(value, dict):
        result_dict: dict[str, Any] = {}
        for key, item in value.items():
            replaced, item_used = replace_asset_placeholders(item, replacements)
            result_dict[key] = replaced
            used.update(item_used)
        return result_dict, used
    return value, used


async def prepare_workflow_for_node(node: GPUNode, job: Job) -> dict[str, Any]:
    if not job.asset_ids:
        return job.prompt

    replacements: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(45.0, connect=5.0)) as client:
        for index, asset_id in enumerate(job.asset_ids):
            source = asset_path(asset_id)
            if not source.is_file():
                raise ValueError(f"Reference asset is missing: {asset_id}")
            image = await asyncio.to_thread(source.read_bytes)
            upload_name = f"{job.id}-{index}.png"
            response = await client.post(
                f"{node.url}/upload/image",
                files={"image": (upload_name, image, "image/png")},
                data={
                    "type": "input",
                    "subfolder": "fluction",
                    "overwrite": "true",
                },
            )
            response.raise_for_status()
            uploaded = response.json()
            name = str(uploaded.get("name", ""))
            subfolder = str(uploaded.get("subfolder", ""))
            if not name or any(part in name for part in ("..", "/", "\\")):
                raise ValueError("ComfyUI returned an invalid asset filename")
            if ".." in subfolder or "\\" in subfolder:
                raise ValueError("ComfyUI returned an invalid asset subfolder")
            reference = f"{subfolder}/{name}" if subfolder else name
            replacements[f"__FLUCTION_ASSET_{index}__"] = reference

    hydrated, used = replace_asset_placeholders(job.prompt, replacements)
    missing = set(replacements) - used
    if missing:
        raise ValueError("Workflow does not reference every supplied asset")
    if not isinstance(hydrated, dict):
        raise ValueError("Hydrated workflow is invalid")
    return hydrated


async def send_to_comfyui(node: GPUNode, prompt: dict[str, Any]) -> dict[str, Any]:
    timeout = httpx.Timeout(30.0, connect=5.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(f"{node.url}/prompt", json={"prompt": prompt})
        if not response.is_success:
            try:
                detail = response.json()
                detail_text = json.dumps(detail, ensure_ascii=False, separators=(",", ":"))
            except Exception:
                detail_text = response.text
            raise ValueError(
                f"ComfyUI rejected workflow ({response.status_code}): {detail_text[:350]}"
            )
        response.raise_for_status()
        data = response.json()
        if "error" in data:
            detail = data["error"]
            message = detail.get("message", "Unknown error") if isinstance(detail, dict) else str(detail)
            raise ValueError(f"ComfyUI rejected workflow: {message}")

        prompt_id = data.get("prompt_id")
        if not prompt_id:
            raise ValueError("No prompt_id returned from ComfyUI")

        deadline = time.monotonic() + GENERATION_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            await asyncio.sleep(2)
            history_response = await client.get(f"{node.url}/history/{prompt_id}")
            history_response.raise_for_status()
            history = history_response.json()
            if prompt_id not in history:
                continue

            status = history[prompt_id].get("status", {})
            if status.get("status_str") == "error":
                raise ValueError("ComfyUI execution failed")

            outputs = history[prompt_id].get("outputs", {})
            if not outputs:
                raise ValueError("No outputs returned")

            images: list[str] = []
            for node_output in outputs.values():
                for image in node_output.get("images", []):
                    params = urlencode({
                        "filename": image.get("filename", ""),
                        "subfolder": image.get("subfolder", ""),
                        "type": image.get("type", "output"),
                        "node": node.id,
                    })
                    images.append(f"/api/image?{params}")
            if not images:
                raise ValueError("No image outputs returned")
            return {"status": "done", "node": node.id, "images": images}

    raise TimeoutError("Generation timed out waiting for ComfyUI")


async def run_job(node: GPUNode, job: Job) -> None:
    started = time.monotonic()
    try:
        prompt = await prepare_workflow_for_node(node, job)
        if engine_for(prompt) == 'flux3':
            system_prompts = json.loads(FLUX3_SYSTEM_PROMPTS_PATH.read_text())
            result = await asyncio.wait_for(execute_pipeline(node, prompt, job.id, system_prompts,
                send_to_comfyui, GENERATION_TIMEOUT_SECONDS), timeout=GENERATION_TIMEOUT_SECONDS)
        else:
            result = await send_to_comfyui(node, prompt)
        result["job_id"] = job.id
        result["execution_seconds"] = round(time.monotonic() - started, 3)
        await asyncio.to_thread(broker.complete, job.id, result)
        metrics["completed_total"] += 1
        future = waiters.get(job.id)
        if future and not future.done():
            future.set_result(result)
    except Exception as error:
        error_message = str(error) if isinstance(error, PipelineModerationError) else f"{type(error).__name__}: {str(error)[:400]}"
        await asyncio.to_thread(broker.fail, job.id, error_message)
        metrics["failed_total"] += 1
        future = waiters.get(job.id)
        if future and not future.done():
            future.set_exception(error)
    finally:
        await asyncio.to_thread(delete_assets, job.asset_ids)
        waiters.pop(job.id, None)
        async with scheduler_lock:
            node.active = max(0, node.active - 1)
        await dispatch_queue()


async def dispatch_queue() -> None:
    # 여러 요청과 health loop가 동시에 호출해도 GPU 슬롯을 중복 예약하지 않는다.
    async with dispatch_lock:
        empty_nodes: set[str] = set()
        while True:
            async with scheduler_lock:
                node = pick_node(empty_nodes)
                if node is None:
                    return
                node.active += 1
                node.last_assigned_at = time.time()

            try:
                engine = 'flux3' if node.labels.get('model') == 'flux3' else 'flux2'
                job = await asyncio.to_thread(broker.claim, node.id, engine)
            except Exception:
                async with scheduler_lock:
                    node.active = max(0, node.active - 1)
                raise

            if job is None:
                async with scheduler_lock:
                    node.active = max(0, node.active - 1)
                empty_nodes.add(node.id)
                continue
            asyncio.create_task(run_job(node, job))


@asynccontextmanager
async def lifespan(_: FastAPI):
    global health_task
    if len(LB_SHARED_TOKEN) < 32:
        raise RuntimeError("LB_SHARED_TOKEN must contain at least 32 characters")
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(
        prune_assets, time.time() - ASSET_RETENTION_SECONDS
    )
    recovered = await asyncio.to_thread(broker.recover_running)
    if recovered:
        print(json.dumps({
            "event": "broker_jobs_recovered",
            "count": recovered,
        }), flush=True)
    await reload_nodes()
    await refresh_health()
    await dispatch_queue()
    health_task = asyncio.create_task(health_loop())
    try:
        yield
    finally:
        if health_task:
            health_task.cancel()
            try:
                await health_task
            except asyncio.CancelledError:
                pass


app = FastAPI(title="Fluction GPU Scheduler", lifespan=lifespan)


@app.get("/healthz")
async def healthz():
    healthy = sum(1 for node in nodes.values() if node.enabled and node.healthy)
    return {"ok": True, "healthy_nodes": healthy, "configured_nodes": len(nodes), "ai_paused": AI_PAUSE_FILE.exists()}


@app.get("/status")
async def status(x_lb_token: str | None = Header(default=None, alias="X-LB-Token")):
    authorize(x_lb_token)
    counts = await asyncio.to_thread(broker.counts)
    usable_slots = sum(node.max_concurrency for node in nodes.values() if node.enabled and node.healthy)
    wait = await asyncio.to_thread(broker.estimated_wait, usable_slots)
    return {
        "ai_paused": AI_PAUSE_FILE.exists(),
        "estimated_wait_seconds": wait,
        "wait_estimate_excludes_generation": True,
        "queue_length": counts["queued"],
        "queue_capacity": QUEUE_MAX_SIZE,
        "jobs": counts,
        "nodes": [
            {
                "id": node.id,
                "url": node.url,
                "enabled": node.enabled,
                "healthy": node.healthy,
                "active": node.active,
                "max_concurrency": node.max_concurrency,
                "labels": node.labels,
                "last_error": node.last_error,
                "last_health_at": node.last_health_at,
            }
            for node in sorted(nodes.values(), key=lambda item: item.id)
        ],
    }


@app.post("/reload")
async def reload_config(x_lb_token: str | None = Header(default=None, alias="X-LB-Token")):
    authorize(x_lb_token)
    await reload_nodes()
    await refresh_health()
    await dispatch_queue()
    return {"ok": True, "nodes": len(nodes)}


@app.post("/assets", status_code=201)
async def upload_asset(
    request: Request,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    authorize(x_lb_token)
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type != "image/png":
        raise HTTPException(status_code=415, detail="Only normalized PNG assets are accepted")
    declared_size = request.headers.get("content-length")
    if declared_size:
        try:
            parsed_size = int(declared_size)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid Content-Length") from exc
        if parsed_size < 0:
            raise HTTPException(status_code=400, detail="Invalid Content-Length")
        if parsed_size > ASSET_MAX_BYTES:
            raise HTTPException(status_code=413, detail="Asset is too large")

    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    asset_id = uuid.uuid4().hex
    destination = asset_path(asset_id)
    temporary = ASSET_DIR / f".{asset_id}.upload"
    size = 0
    try:
        with temporary.open("xb") as output:
            async for chunk in request.stream():
                size += len(chunk)
                if size > ASSET_MAX_BYTES:
                    raise HTTPException(status_code=413, detail="Asset is too large")
                output.write(chunk)
        if size < len(PNG_SIGNATURE):
            raise HTTPException(status_code=400, detail="Asset is empty")
        with temporary.open("rb") as uploaded:
            if uploaded.read(len(PNG_SIGNATURE)) != PNG_SIGNATURE:
                raise HTTPException(status_code=400, detail="Asset is not a PNG image")
        temporary.replace(destination)
    except HTTPException:
        temporary.unlink(missing_ok=True)
        raise
    except Exception:
        temporary.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Asset storage failed")
    return {"asset_id": asset_id, "size": size}


@app.delete("/assets/{asset_id}")
async def delete_asset(
    asset_id: str,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    authorize(x_lb_token)
    if not ASSET_ID_PATTERN.fullmatch(asset_id):
        raise HTTPException(status_code=404)
    asset_path(asset_id).unlink(missing_ok=True)
    return {"ok": True}


async def enqueue_request(request: GenerateRequest) -> Job:
    metrics["requests_total"] += 1
    if (request.idempotency_key is None) != (request.request_fingerprint is None):
        metrics["rejected_total"] += 1
        raise HTTPException(
            status_code=400,
            detail="idempotency_key and request_fingerprint must be provided together",
        )
    if request.idempotency_key is not None:
        if (
            not REQUEST_KEY_PATTERN.fullmatch(request.idempotency_key)
            or not REQUEST_KEY_PATTERN.fullmatch(request.request_fingerprint or "")
        ):
            metrics["rejected_total"] += 1
            raise HTTPException(status_code=400, detail="Invalid idempotency metadata")
        existing = await asyncio.to_thread(
            broker.get_by_request_key, request.idempotency_key
        )
        if existing is not None:
            if existing.request_fingerprint != request.request_fingerprint:
                metrics["rejected_total"] += 1
                raise HTTPException(
                    status_code=409,
                    detail="Idempotency key was already used for a different request",
                )
            return existing
    # Preserve access to existing idempotent jobs, but reject new work while
    # the operator lends these GPUs to another workload. No broker row is made.
    if AI_PAUSE_FILE.exists():
        metrics["rejected_total"] += 1
        raise HTTPException(
            status_code=503,
            detail={"code": "AI_PAUSED", "message": "Image generation is temporarily paused by the operator"},
            headers={"Retry-After": "60"},
        )
    if engine_for(request.prompt) == 'flux3':
        try:
            data = validate_payload(request.prompt)
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error))
        if bool(data['reference']) != bool(request.assets) or len(request.assets) > 1:
            raise HTTPException(status_code=400, detail='Reference asset metadata mismatch')
        if (len(os.getenv('GENERATION_PIPELINE_TOKEN', '')) < 64
            or not os.getenv('GENERATION_PIPELINE_REVIEW_URL', '').startswith(('https://', 'http://'))
            or not FLUX3_SYSTEM_PROMPTS_PATH.is_file()):
            raise HTTPException(status_code=503, detail='FLUX3 pipeline is not ready')
    engine = engine_for(request.prompt)
    if not any(n.enabled and ('flux3' if n.labels.get('model') == 'flux3' else 'flux2') == engine for n in nodes.values()):
        raise HTTPException(status_code=503, detail='Requested generation engine is not available')
    payload_size = len(
        json.dumps(request.prompt, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )
    if payload_size > PROMPT_MAX_BYTES:
        metrics["rejected_total"] += 1
        raise HTTPException(status_code=413, detail="Workflow payload is too large")
    if len(set(request.assets)) != len(request.assets):
        metrics["rejected_total"] += 1
        raise HTTPException(status_code=400, detail="Duplicate asset ids are not allowed")
    for asset_id in request.assets:
        if not ASSET_ID_PATTERN.fullmatch(asset_id) or not asset_path(asset_id).is_file():
            metrics["rejected_total"] += 1
            raise HTTPException(status_code=400, detail="Reference asset is invalid or expired")
    try:
        return await asyncio.to_thread(
            broker.enqueue,
            request.prompt,
            request.priority,
            QUEUE_MAX_SIZE,
            request.assets,
            request.idempotency_key,
            request.request_fingerprint,
        )
    except IdempotencyConflictError:
        metrics["rejected_total"] += 1
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was already used for a different request",
        )
    except QueueFullError:
        metrics["rejected_total"] += 1
        raise HTTPException(status_code=503, detail="Generation queue is full")


@app.post("/jobs", status_code=202)
async def submit_job(
    request: GenerateRequest,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    """Persist a job and return its id before GPU execution starts."""
    authorize(x_lb_token)
    job = await enqueue_request(request)
    await dispatch_queue()
    return {
        "job_id": job.id,
        "state": job.state,
        "priority": job.priority,
        "created_at": job.created_at,
        "idempotency_key": job.request_key,
    }


@app.post("/generate")
async def generate(
    request: GenerateRequest,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    authorize(x_lb_token)
    loop = asyncio.get_running_loop()
    job = await enqueue_request(request)

    future = loop.create_future()
    waiters[job.id] = future

    await dispatch_queue()
    try:
        return await asyncio.wait_for(asyncio.shield(future), timeout=REQUEST_TIMEOUT_SECONDS)
    except asyncio.TimeoutError:
        metrics["timed_out_total"] += 1
        waiters.pop(job.id, None)
        future.cancel()
        cancelled = await asyncio.to_thread(broker.cancel_queued, job.id)
        state = "cancelled" if cancelled else "running"
        raise HTTPException(
            status_code=504,
            detail={
                "message": "Generation request timed out",
                "job_id": job.id,
                "state": state,
            },
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception:
        raise HTTPException(status_code=502, detail="GPU worker failed")


@app.get("/jobs/by-request/{request_key}")
async def get_job_by_request(
    request_key: str,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    authorize(x_lb_token)
    if not REQUEST_KEY_PATTERN.fullmatch(request_key):
        raise HTTPException(status_code=404)
    job = await asyncio.to_thread(broker.get_by_request_key, request_key)
    if job is None:
        raise HTTPException(status_code=404)
    return {
        "job_id": job.id,
        "state": job.state,
        "priority": job.priority,
        "node": job.assigned_node,
        "attempts": job.attempts,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "result": job.result,
        "error": job.error,
        "idempotency_key": job.request_key,
    }


@app.get("/jobs/{job_id}")
async def get_job(
    job_id: str,
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    """Return job state/result without exposing its original workflow payload."""
    authorize(x_lb_token)
    if not JOB_ID_PATTERN.fullmatch(job_id):
        raise HTTPException(status_code=404)
    job = await asyncio.to_thread(broker.get, job_id)
    if job is None:
        raise HTTPException(status_code=404)
    return {
        "job_id": job.id,
        "state": job.state,
        "priority": job.priority,
        "node": job.assigned_node,
        "attempts": job.attempts,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "result": job.result,
        "error": job.error,
    }


@app.get("/image")
async def image(
    filename: str = Query(min_length=1, max_length=255),
    node: str = Query(min_length=1, max_length=64),
    subfolder: str = Query(default="", max_length=255),
    type: str = Query(default="output", max_length=32),
    x_lb_token: str | None = Header(default=None, alias="X-LB-Token"),
):
    authorize(x_lb_token)
    if not NODE_ID_PATTERN.fullmatch(node):
        raise HTTPException(status_code=404)
    if any(part in filename for part in ("..", "/", "\\")):
        raise HTTPException(status_code=404)
    if ".." in subfolder or "\\" in subfolder:
        raise HTTPException(status_code=404)
    gpu_node = nodes.get(node)
    if not gpu_node:
        raise HTTPException(status_code=404)

    params = {"filename": filename, "subfolder": subfolder, "type": type}
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            upstream = await client.get(f"{gpu_node.url}/view", params=params)
        if upstream.status_code != 200:
            raise HTTPException(status_code=404)
        return Response(
            content=upstream.content,
            media_type=upstream.headers.get("content-type", "image/png"),
            headers={"Cache-Control": "private, max-age=300"},
        )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="GPU image proxy failed")


@app.get("/metrics", response_class=PlainTextResponse)
async def prometheus_metrics():
    counts = await asyncio.to_thread(broker.counts)
    storage_bytes = await asyncio.to_thread(broker.storage_bytes)
    staged_asset_bytes = await asyncio.to_thread(asset_storage_bytes)
    oldest_queued_age = await asyncio.to_thread(broker.oldest_queued_age)
    lines = [
        "# HELP fluction_lb_queue_length Number of requests waiting for a GPU slot.",
        "# TYPE fluction_lb_queue_length gauge",
        f"fluction_lb_queue_length {counts['queued']}",
        "# HELP fluction_lb_running_jobs Number of jobs assigned to GPU workers.",
        "# TYPE fluction_lb_running_jobs gauge",
        f"fluction_lb_running_jobs {counts['running']}",
        "# HELP fluction_lb_oldest_queued_age_seconds Age of the oldest queued job.",
        "# TYPE fluction_lb_oldest_queued_age_seconds gauge",
        f"fluction_lb_oldest_queued_age_seconds {oldest_queued_age:.3f}",
        "# HELP fluction_lb_broker_bytes SQLite broker database and WAL size in bytes.",
        "# TYPE fluction_lb_broker_bytes gauge",
        f"fluction_lb_broker_bytes {storage_bytes}",
        "# HELP fluction_lb_asset_bytes Staged img2img reference asset size in bytes.",
        "# TYPE fluction_lb_asset_bytes gauge",
        f"fluction_lb_asset_bytes {staged_asset_bytes}",
        "# HELP fluction_lb_requests_total Generation requests accepted by the LB.",
        "# TYPE fluction_lb_requests_total counter",
        f"fluction_lb_requests_total {metrics['requests_total']}",
    ]
    for name in ("completed_total", "failed_total", "timed_out_total", "rejected_total"):
        metric_name = f"fluction_lb_{name}"
        lines.extend([
            f"# TYPE {metric_name} counter",
            f"{metric_name} {metrics[name]}",
        ])
    for gpu_node in sorted(nodes.values(), key=lambda item: item.id):
        node_id = gpu_node.id.replace("\\", "\\\\").replace('"', '\\"')
        enabled = "true" if gpu_node.enabled else "false"
        lines.append(
            f'fluction_lb_gpu_healthy{{node="{node_id}",enabled="{enabled}"}} '
            f'{1 if gpu_node.healthy else 0}'
        )
        lines.append(f'fluction_lb_gpu_active{{node="{node_id}"}} {gpu_node.active}')
        lines.append(
            f'fluction_lb_gpu_capacity{{node="{node_id}"}} {gpu_node.max_concurrency}'
        )
    return "\n".join(lines) + "\n"
