"""CPU-resident Qwen3Guard moderation service for Fluction."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import re
import threading
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Literal, cast

import torch
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from transformers import AutoModelForCausalLM, AutoTokenizer
from review_queue import ReviewQueue, ReviewQueueBusy


MODEL_PATH = os.getenv("MODERATION_MODEL_PATH", "/data/models/Qwen3Guard-Gen-0.6B")
MODEL_NAME = os.getenv("MODERATION_MODEL_NAME", "Qwen/Qwen3Guard-Gen-0.6B")
SHARED_TOKEN = os.getenv("MODERATION_SHARED_TOKEN", "")
CPU_THREADS = max(1, min(16, int(os.getenv("MODERATION_CPU_THREADS", "4"))))
PARALLEL_REQUESTS = max(1, min(4, int(os.getenv("MODERATION_PARALLEL_REQUESTS", "2"))))
MAX_INPUT_CHARS = max(256, min(16000, int(os.getenv("MODERATION_MAX_INPUT_CHARS", "8000"))))
CACHE_SIZE = max(0, min(10000, int(os.getenv("MODERATION_CACHE_SIZE", "1000"))))
CACHE_TTL_SECONDS = max(0, int(os.getenv("MODERATION_CACHE_TTL_SECONDS", "3600")))

SafetyLevel = Literal["safe", "controversial", "unsafe"]
Decision = Literal["allow", "block"]


class ModerateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_INPUT_CHARS)
    request_id: str | None = Field(default=None, max_length=128)
    review_priority: int = Field(default=0, ge=0, le=100)


class ModerateResponse(BaseModel):
    decision: Decision
    severity: SafetyLevel
    categories: list[str]
    model: str
    latency_ms: float
    cached: bool = False


@dataclass(frozen=True)
class CachedDecision:
    created_at: float
    severity: SafetyLevel
    categories: list[str]


tokenizer = None
model = None
model_ready = False
model_loaded_at = 0.0
review_queue = ReviewQueue(
    PARALLEL_REQUESTS,
    capacity=max(1, min(128, int(os.getenv("MODERATION_QUEUE_CAPACITY", "16")))),
    wait_seconds=max(0.1, min(10, float(os.getenv("MODERATION_QUEUE_WAIT_SECONDS", "3")))),
)
cache_lock = threading.Lock()
result_cache: OrderedDict[str, CachedDecision] = OrderedDict()
metrics_lock = threading.Lock()
metrics = {
    "requests_total": 0,
    "allowed_total": 0,
    "blocked_total": 0,
    "controversial_total": 0,
    "errors_total": 0,
    "cache_hits_total": 0,
    "latency_ms_sum": 0.0,
}


def authorize(token: str | None) -> None:
    if len(SHARED_TOKEN) < 32:
        raise HTTPException(status_code=503, detail="Service authentication is not configured")
    if not (token and hmac.compare_digest(token, SHARED_TOKEN)):
        raise HTTPException(status_code=401, detail="Unauthorized")


def cache_key(text: str) -> str:
    return hashlib.sha256(text.strip().encode("utf-8")).hexdigest()


def get_cached(text: str) -> CachedDecision | None:
    if CACHE_SIZE == 0 or CACHE_TTL_SECONDS == 0:
        return None
    key = cache_key(text)
    now = time.time()
    with cache_lock:
        item = result_cache.get(key)
        if item is None:
            return None
        if now - item.created_at > CACHE_TTL_SECONDS:
            result_cache.pop(key, None)
            return None
        result_cache.move_to_end(key)
        return item


def put_cached(text: str, severity: SafetyLevel, categories: list[str]) -> None:
    if CACHE_SIZE == 0:
        return
    key = cache_key(text)
    with cache_lock:
        result_cache[key] = CachedDecision(time.time(), severity, categories)
        result_cache.move_to_end(key)
        while len(result_cache) > CACHE_SIZE:
            result_cache.popitem(last=False)


def parse_output(output: str) -> tuple[SafetyLevel, list[str]]:
    safety_match = re.search(r"Safety:\s*(Safe|Unsafe|Controversial)", output, re.IGNORECASE)
    if not safety_match:
        raise ValueError(f"Unparseable model response: {output[:200]!r}")
    severity = cast(SafetyLevel, safety_match.group(1).lower())
    category_match = re.search(r"Categories?:\s*([^\n\r]+)", output, re.IGNORECASE)
    categories: list[str] = []
    if category_match:
        raw_categories = category_match.group(1).strip()
        if raw_categories.lower() != "none":
            categories = [
                item.strip()
                for item in re.split(r"[,;|]", raw_categories)
                if item.strip() and item.strip().lower() != "none"
            ][:16]
    return severity, categories


def run_inference(text: str) -> tuple[SafetyLevel, list[str]]:
    if tokenizer is None or model is None:
        raise RuntimeError("Model is not ready")
    rendered = tokenizer.apply_chat_template(
        [{"role": "user", "content": text}],
        tokenize=False,
    )
    inputs = tokenizer([rendered], return_tensors="pt")
    with torch.inference_mode():
        generated = model.generate(
            **inputs,
            max_new_tokens=64,
            do_sample=False,
            use_cache=True,
            pad_token_id=tokenizer.eos_token_id,
        )
    new_tokens = generated[0][inputs.input_ids.shape[-1]:]
    output = tokenizer.decode(new_tokens, skip_special_tokens=True)
    return parse_output(output)


def load_model() -> None:
    global tokenizer, model, model_ready, model_loaded_at
    torch.set_num_threads(CPU_THREADS)
    try:
        torch.set_num_interop_threads(1)
    except RuntimeError:
        pass
    tokenizer = AutoTokenizer.from_pretrained(
        MODEL_PATH, local_files_only=True, trust_remote_code=False,
    )
    model = AutoModelForCausalLM.from_pretrained(
        MODEL_PATH,
        local_files_only=True,
        trust_remote_code=False,
        use_safetensors=True,
        dtype=torch.bfloat16,
    ).to("cpu").eval()
    run_inference("A peaceful landscape under a clear night sky")
    model_loaded_at = time.time()
    model_ready = True


@asynccontextmanager
async def lifespan(_: FastAPI):
    if len(SHARED_TOKEN) < 32:
        raise RuntimeError("MODERATION_SHARED_TOKEN must contain at least 32 characters")
    await asyncio.to_thread(load_model)
    yield


app = FastAPI(title="Fluction Local Moderation", version="1.0", lifespan=lifespan)


@app.get("/healthz")
async def healthz(x_moderation_token: str | None = Header(default=None, alias="X-Moderation-Token")):
    authorize(x_moderation_token)
    return {
        "ok": model_ready,
        "model": MODEL_NAME,
        "device": "cpu",
        "cpu_threads": CPU_THREADS,
        "parallel_requests": PARALLEL_REQUESTS,
        "queue_waiting": len(review_queue.waiters),
        "queue_active": review_queue.active,
        "queue_rejected": review_queue.rejected,
        "loaded_at": model_loaded_at,
    }


@app.post("/moderate", response_model=ModerateResponse)
async def moderate(
    request: ModerateRequest,
    x_moderation_token: str | None = Header(default=None, alias="X-Moderation-Token"),
):
    authorize(x_moderation_token)
    if not model_ready:
        raise HTTPException(status_code=503, detail="Model is not ready")

    started = time.perf_counter()
    cached = get_cached(request.text)
    if cached is not None:
        elapsed = (time.perf_counter() - started) * 1000
        decision: Decision = "block" if cached.severity == "unsafe" else "allow"
        with metrics_lock:
            metrics["requests_total"] += 1
            metrics["cache_hits_total"] += 1
            metrics["blocked_total" if decision == "block" else "allowed_total"] += 1
            if cached.severity == "controversial":
                metrics["controversial_total"] += 1
            metrics["latency_ms_sum"] += elapsed
        return ModerateResponse(
            decision=decision,
            severity=cached.severity,
            categories=cached.categories,
            model=MODEL_NAME,
            latency_ms=round(elapsed, 2),
            cached=True,
        )

    try:
        severity, categories = await review_queue.run(
            request.review_priority, lambda: asyncio.to_thread(run_inference, request.text))
    except ReviewQueueBusy as error:
        raise HTTPException(status_code=503, detail="Moderation is busy", headers={"Retry-After": "2"}) from error
    except Exception as error:
        with metrics_lock:
            metrics["errors_total"] += 1
        raise HTTPException(status_code=502, detail=type(error).__name__) from error

    elapsed = (time.perf_counter() - started) * 1000
    # Product policy: controversial prompts are generated; only unsafe is blocked.
    decision: Decision = "block" if severity == "unsafe" else "allow"
    put_cached(request.text, severity, categories)
    with metrics_lock:
        metrics["requests_total"] += 1
        metrics["blocked_total" if decision == "block" else "allowed_total"] += 1
        if severity == "controversial":
            metrics["controversial_total"] += 1
        metrics["latency_ms_sum"] += elapsed
    return ModerateResponse(
        decision=decision,
        severity=severity,
        categories=categories,
        model=MODEL_NAME,
        latency_ms=round(elapsed, 2),
    )


@app.get("/metrics", response_class=PlainTextResponse)
async def prometheus_metrics():
    with metrics_lock:
        snapshot = dict(metrics)
    return "\n".join([
        "# TYPE fluction_moderation_ready gauge",
        f"fluction_moderation_ready {1 if model_ready else 0}",
        "# TYPE fluction_moderation_requests_total counter",
        f"fluction_moderation_requests_total {snapshot['requests_total']}",
        "# TYPE fluction_moderation_allowed_total counter",
        f"fluction_moderation_allowed_total {snapshot['allowed_total']}",
        "# TYPE fluction_moderation_blocked_total counter",
        f"fluction_moderation_blocked_total {snapshot['blocked_total']}",
        "# TYPE fluction_moderation_controversial_total counter",
        f"fluction_moderation_controversial_total {snapshot['controversial_total']}",
        "# TYPE fluction_moderation_errors_total counter",
        f"fluction_moderation_errors_total {snapshot['errors_total']}",
        "# TYPE fluction_moderation_cache_hits_total counter",
        f"fluction_moderation_cache_hits_total {snapshot['cache_hits_total']}",
        "# TYPE fluction_moderation_latency_ms_sum counter",
        f"fluction_moderation_latency_ms_sum {snapshot['latency_ms_sum']:.3f}",
        "",
    ])
