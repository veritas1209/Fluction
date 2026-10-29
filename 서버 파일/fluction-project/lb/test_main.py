import os
import asyncio
import tempfile
import unittest
import json
from unittest.mock import patch, AsyncMock
from pathlib import Path


_IMPORT_DIR = tempfile.TemporaryDirectory()
os.environ["BROKER_PATH"] = str(Path(_IMPORT_DIR.name) / "import.db")
os.environ["ASSET_DIR"] = str(Path(_IMPORT_DIR.name) / "assets")
os.environ["GPU_SERVERS"] = ""
os.environ['GPU_CONFIG_PATH'] = str(Path(_IMPORT_DIR.name) / 'nodes.json')
os.environ['AI_PAUSE_FILE'] = str(Path(_IMPORT_DIR.name) / 'paused')

import main  # noqa: E402
from broker import MiniBroker  # noqa: E402


def tearDownModule():
    _IMPORT_DIR.cleanup()


class LoadBalancerRuntimeTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        main.broker = MiniBroker(Path(self.temp_dir.name) / "broker.db")
        main.nodes.clear()
        main.waiters.clear()
        main.nodes["gpu-test"] = main.GPUNode(
            id="gpu-test",
            url="http://gpu.invalid",
            healthy=True,
        )

        async def fake_generate(node, prompt):
            return {
                "status": "done",
                "node": node.id,
                "images": ["/api/image?filename=test.png"],
            }

        self.original_generate = main.send_to_comfyui
        main.send_to_comfyui = fake_generate
        self.original_authorize = main.authorize
        main.authorize = lambda token: None

    def tearDown(self):
        main.send_to_comfyui = self.original_generate
        main.authorize = self.original_authorize
        main.nodes.clear()
        main.waiters.clear()
        self.temp_dir.cleanup()

    async def test_generate_persists_result_and_exposes_job_status(self):
        result = await main.generate(
            main.GenerateRequest(prompt={"test": 1}, priority=10),
            None,
        )

        self.assertRegex(result["job_id"], r"^[a-f0-9]{32}$")
        job = await main.get_job(result["job_id"], None)
        self.assertEqual(job["state"], "done")
        self.assertEqual(job["priority"], 10)
        self.assertEqual(job["node"], "gpu-test")
        self.assertIsNone(job.get("prompt"))

    async def test_submit_returns_id_before_result_can_be_polled(self):
        submitted = await main.submit_job(
            main.GenerateRequest(prompt={"async": True}, priority=20),
            None,
        )
        self.assertIn(submitted["state"], ("queued", "running"))

        job = None
        for _ in range(20):
            job = await main.get_job(submitted["job_id"], None)
            if job["state"] == "done":
                break
            await asyncio.sleep(0.01)

        self.assertEqual(job["state"], "done")
        self.assertEqual(job["priority"], 20)

    async def test_moderation_reason_is_persisted_as_structured_data(self):
        from flux3_pipeline import PipelineModerationError
        path = Path(self.temp_dir.name) / 'system-prompts.json'
        path.write_text('{}')
        queued = main.broker.enqueue({'__fluction_flux3__': {'version': 1}})
        job = main.broker.claim('gpu-test', 'flux3')
        node = main.nodes['gpu-test']; node.active = 1
        error = PipelineModerationError('MODERATION_BLOCKED', {'source': 'ai', 'category': 'sexual'})
        with patch.object(main, 'FLUX3_SYSTEM_PROMPTS_PATH', path), \
             patch.object(main, 'execute_pipeline', AsyncMock(side_effect=error)):
            await main.run_job(node, job)
        stored = await main.get_job(queued.id, None)
        self.assertEqual(stored['state'], 'failed')
        self.assertEqual(json.loads(stored['error']), error.details)
        self.assertEqual(node.active, 0)

    def test_asset_placeholder_replacement_is_exact(self):
        workflow = {
            "4": {"inputs": {"image": "__FLUCTION_ASSET_0__"}},
            "note": "__FLUCTION_ASSET_0___suffix",
        }
        hydrated, used = main.replace_asset_placeholders(
            workflow,
            {"__FLUCTION_ASSET_0__": "fluction/job-0.png"},
        )
        self.assertEqual(hydrated["4"]["inputs"]["image"], "fluction/job-0.png")
        self.assertEqual(hydrated["note"], "__FLUCTION_ASSET_0___suffix")
        self.assertEqual(used, {"__FLUCTION_ASSET_0__"})


    async def test_submit_idempotency_returns_same_job_and_lookup(self):
        key, fingerprint = "4" * 64, "5" * 64
        request = main.GenerateRequest(
            prompt={"same": True}, priority=10,
            idempotency_key=key, request_fingerprint=fingerprint,
        )
        first = await main.submit_job(request, None)
        second = await main.submit_job(request, None)
        self.assertEqual(first["job_id"], second["job_id"])
        found = await main.get_job_by_request(key, None)
        self.assertEqual(found["job_id"], first["job_id"])

    async def test_submit_idempotency_mismatch_returns_conflict(self):
        from fastapi import HTTPException
        key = "6" * 64
        await main.submit_job(main.GenerateRequest(
            prompt={"one": True}, idempotency_key=key, request_fingerprint="7" * 64,
        ), None)
        with self.assertRaises(HTTPException) as caught:
            await main.submit_job(main.GenerateRequest(
                prompt={"two": True}, idempotency_key=key, request_fingerprint="8" * 64,
            ), None)
        self.assertEqual(caught.exception.status_code, 409)


if __name__ == "__main__":
    unittest.main()
