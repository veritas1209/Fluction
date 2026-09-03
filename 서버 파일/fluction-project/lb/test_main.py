import os
import asyncio
import tempfile
import unittest
from pathlib import Path


_IMPORT_DIR = tempfile.TemporaryDirectory()
os.environ["BROKER_PATH"] = str(Path(_IMPORT_DIR.name) / "import.db")
os.environ["GPU_SERVERS"] = ""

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

    def tearDown(self):
        main.send_to_comfyui = self.original_generate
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


if __name__ == "__main__":
    unittest.main()
