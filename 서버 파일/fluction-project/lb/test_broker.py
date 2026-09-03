import tempfile
import unittest
from pathlib import Path

from broker import MiniBroker


class MiniBrokerTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.broker = MiniBroker(Path(self.temp_dir.name) / "broker.db")

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_claims_highest_priority_then_oldest(self):
        low = self.broker.enqueue({"name": "low"}, priority=0)
        high_first = self.broker.enqueue({"name": "high-first"}, priority=10)
        high_second = self.broker.enqueue({"name": "high-second"}, priority=10)

        self.assertEqual(self.broker.claim("gpu-a").id, high_first.id)
        self.assertEqual(self.broker.claim("gpu-b").id, high_second.id)
        self.assertEqual(self.broker.claim("gpu-a").id, low.id)

    def test_restart_requeues_running_job(self):
        queued = self.broker.enqueue({"prompt": 1})
        claimed = self.broker.claim("gpu-a")
        self.assertEqual(claimed.id, queued.id)
        self.assertEqual(self.broker.recover_running(), 1)

        recovered = self.broker.claim("gpu-b")
        self.assertEqual(recovered.id, queued.id)
        self.assertEqual(recovered.attempts, 2)
        self.assertEqual(recovered.assigned_node, "gpu-b")

    def test_result_and_queue_cancel_are_persisted(self):
        running = self.broker.enqueue({"prompt": 1})
        queued = self.broker.enqueue({"prompt": 2})
        self.broker.claim("gpu-a")

        self.assertTrue(self.broker.complete(running.id, {"images": ["one.png"]}))
        self.assertTrue(self.broker.cancel_queued(queued.id))
        self.assertEqual(self.broker.get(running.id).result["images"], ["one.png"])
        self.assertEqual(self.broker.counts()["cancelled"], 1)

    def test_oldest_queued_age_ignores_running_jobs(self):
        queued = self.broker.enqueue({"prompt": 1})
        self.assertAlmostEqual(
            self.broker.oldest_queued_age(now=queued.created_at + 12.5),
            12.5,
        )
        self.broker.claim("gpu-a")
        self.assertEqual(self.broker.oldest_queued_age(now=queued.created_at + 20), 0)


if __name__ == "__main__":
    unittest.main()
