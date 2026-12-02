import asyncio
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from collections import deque

app = FastAPI()

GPU_SERVERS = [
    {"url": "http://172.141.0.201:8188", "busy": False, "id": 0},
    {"url": "http://172.141.0.201:8189", "busy": False, "id": 1},
]

queue = deque()
queue_lock = asyncio.Lock()

class GenerateRequest(BaseModel):
    prompt: dict

async def send_to_comfyui(server: dict, prompt: dict):
    server["busy"] = True
    try:
        async with httpx.AsyncClient(timeout=300) as client:
            res = await client.post(f"{server['url']}/prompt", json={"prompt": prompt})
            data = res.json()
            if "error" in data:
                raise ValueError(f"ComfyUI error: {data['error'].get('message', 'Unknown error')}")
            prompt_id = data.get("prompt_id")
            if not prompt_id:
                raise ValueError("No prompt_id returned from ComfyUI")
            for _ in range(150):
                await asyncio.sleep(2)
                history = await client.get(f"{server['url']}/history/{prompt_id}")
                h = history.json()
                if prompt_id in h:
                    status = h[prompt_id].get("status", {})
                    if status.get("status_str") == "error":
                        messages = status.get("messages", [])
                        raise ValueError(f"ComfyUI execution error: {messages}")
                    outputs = h[prompt_id].get("outputs", {})
                    if not outputs:
                        raise ValueError("No outputs returned")
                    images = []
                    for node_id, node_output in outputs.items():
                        if "images" in node_output:
                            for img in node_output["images"]:
                                images.append(f"/api/image?filename={img['filename']}&subfolder={img['subfolder']}&type={img['type']}&gpu={server['id']}")
                    return {"status": "done", "gpu": server["id"], "images": images}
            raise ValueError("Generation timed out waiting for ComfyUI")
    finally:
        server["busy"] = False
        # 작업 완료 후 큐에 대기 중인 요청 처리
        asyncio.create_task(dispatch_queue())

async def dispatch_queue():
    async with queue_lock:
        if not queue:
            return
        # 비어있는 GPU 찾기
        free_gpu = None
        for gpu in GPU_SERVERS:
            if not gpu["busy"]:
                free_gpu = gpu
                break
        if not free_gpu:
            return
        prompt, future = queue.popleft()
        # GPU를 미리 busy로 표시 (중복 할당 방지)
        free_gpu["busy"] = True

    # 락 밖에서 실행
    async def run():
        try:
            result = await send_to_comfyui(free_gpu, prompt)
            if not future.done():
                future.set_result(result)
        except Exception as e:
            if not future.done():
                future.set_exception(e)

    asyncio.create_task(run())

@app.get("/status")
async def status():
    return {
        "queue_length": len(queue),
        "gpus": [{"id": g["id"], "busy": g["busy"]} for g in GPU_SERVERS]
    }

@app.post("/generate")
async def generate(req: GenerateRequest):
    loop = asyncio.get_event_loop()
    future = loop.create_future()

    # 비어있는 GPU가 있으면 즉시 실행, 없으면 큐에 추가
    async with queue_lock:
        free_gpu = None
        for gpu in GPU_SERVERS:
            if not gpu["busy"]:
                free_gpu = gpu
                break

        if free_gpu:
            free_gpu["busy"] = True
        else:
            queue.append((req.prompt, future))

    if free_gpu:
        async def run():
            try:
                result = await send_to_comfyui(free_gpu, req.prompt)
                if not future.done():
                    future.set_result(result)
            except Exception as e:
                if not future.done():
                    future.set_exception(e)
        asyncio.create_task(run())

    try:
        result = await asyncio.wait_for(future, timeout=300)
        return result
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Generation timed out")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
