import os
import asyncio
import tempfile
import unittest
from pathlib import Path


_IMPORT_DIR = tempfile.TemporaryDirectory()
os.environ["BROKER_PATH"] = str(Path(_IMPORT_DIR.name) / "import.db")
os.environ["ASSET_DIR"] = str(Path(_IMPORT_DIR.name) / "assets")
os.environ["GPU_SERVERS"] = ""
os.environ["LB_SHARED_TOKEN"] = "test-only-shared-token-not-a-secret-20261008"

import main  # noqa: E402
from broker import MiniBroker  # noqa: E402


def tearDownModule():
    _IMPORT_DIR.cleanup()


class LoadBalancerRuntimeTest(unittest.IsolatedAsyncioTestCase):
    def test_authorization_fails_closed_and_rejects_wrong_token(self):
        from unittest.mock import patch
        from fastapi import HTTPException
        with patch.object(main, 'LB_SHARED_TOKEN', ''):
            with self.assertRaises(HTTPException) as failure:
                main.authorize(None)
            self.assertEqual(failure.exception.status_code, 503)
        with self.assertRaises(HTTPException) as failure:
            main.authorize('wrong-token')
        self.assertEqual(failure.exception.status_code, 401)
        main.authorize(main.LB_SHARED_TOKEN)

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

    def tearDown(self):
        main.send_to_comfyui = self.original_generate
        main.nodes.clear()
        main.waiters.clear()
        self.temp_dir.cleanup()

    async def test_generate_persists_result_and_exposes_job_status(self):
        result = await main.generate(
            main.GenerateRequest(prompt={"test": 1}, priority=10),
            main.LB_SHARED_TOKEN,
        )

        self.assertRegex(result["job_id"], r"^[a-f0-9]{32}$")
        job = await main.get_job(result["job_id"], main.LB_SHARED_TOKEN)
        self.assertEqual(job["state"], "done")
        self.assertEqual(job["priority"], 10)
        self.assertEqual(job["node"], "gpu-test")
        self.assertIsNone(job.get("prompt"))

    async def test_submit_returns_id_before_result_can_be_polled(self):
        submitted = await main.submit_job(
            main.GenerateRequest(prompt={"async": True}, priority=20),
            main.LB_SHARED_TOKEN,
        )
        self.assertIn(submitted["state"], ("queued", "running"))

        job = None
        for _ in range(20):
            job = await main.get_job(submitted["job_id"], main.LB_SHARED_TOKEN)
            if job["state"] == "done":
                break
            await asyncio.sleep(0.01)

        self.assertEqual(job["state"], "done")
        self.assertEqual(job["priority"], 20)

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
        first = await main.submit_job(request, main.LB_SHARED_TOKEN)
        second = await main.submit_job(request, main.LB_SHARED_TOKEN)
        self.assertEqual(first["job_id"], second["job_id"])
        found = await main.get_job_by_request(key, main.LB_SHARED_TOKEN)
        self.assertEqual(found["job_id"], first["job_id"])

    async def test_submit_idempotency_mismatch_returns_conflict(self):
        from fastapi import HTTPException
        key = "6" * 64
        await main.submit_job(main.GenerateRequest(
            prompt={"one": True}, idempotency_key=key, request_fingerprint="7" * 64,
        ), main.LB_SHARED_TOKEN)
        with self.assertRaises(HTTPException) as caught:
            await main.submit_job(main.GenerateRequest(
                prompt={"two": True}, idempotency_key=key, request_fingerprint="8" * 64,
            ), main.LB_SHARED_TOKEN)
        self.assertEqual(caught.exception.status_code, 409)


if __name__ == "__main__":
    unittest.main()
