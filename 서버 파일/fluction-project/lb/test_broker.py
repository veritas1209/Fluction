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

    def test_asset_ids_survive_enqueue_and_claim(self):
        asset_id = "a" * 32
        queued = self.broker.enqueue(
            {"4": {"inputs": {"image": "__FLUCTION_ASSET_0__"}}},
            priority=5,
            asset_ids=[asset_id],
        )
        self.assertEqual(queued.asset_ids, [asset_id])
        claimed = self.broker.claim("gpu-a")
        self.assertEqual(claimed.asset_ids, [asset_id])


    def test_idempotent_enqueue_returns_original_before_queue_limit(self):
        key = "a" * 64
        fingerprint = "b" * 64
        first = self.broker.enqueue(
            {"prompt": 1}, max_active=1,
            request_key=key, request_fingerprint=fingerprint,
        )
        duplicate = self.broker.enqueue(
            {"prompt": 1}, max_active=1,
            request_key=key, request_fingerprint=fingerprint,
        )
        self.assertEqual(duplicate.id, first.id)
        self.assertEqual(self.broker.counts()["queued"], 1)

    def test_idempotency_mismatch_is_rejected(self):
        from broker import IdempotencyConflictError
        key = "c" * 64
        self.broker.enqueue(
            {"prompt": 1}, request_key=key, request_fingerprint="d" * 64,
        )
        with self.assertRaises(IdempotencyConflictError):
            self.broker.enqueue(
                {"prompt": 2}, request_key=key, request_fingerprint="e" * 64,
            )

    def test_idempotency_survives_restart(self):
        key = "f" * 64
        first = self.broker.enqueue(
            {"prompt": "durable"}, request_key=key, request_fingerprint="1" * 64,
        )
        reopened = MiniBroker(self.broker.path)
        self.assertEqual(reopened.get_by_request_key(key).id, first.id)

    def test_concurrent_duplicate_enqueue_creates_one_job(self):
        from concurrent.futures import ThreadPoolExecutor
        key = "2" * 64
        def enqueue():
            return self.broker.enqueue(
                {"prompt": "same"}, request_key=key, request_fingerprint="3" * 64,
            ).id
        with ThreadPoolExecutor(max_workers=8) as pool:
            ids = list(pool.map(lambda _: enqueue(), range(16)))
        self.assertEqual(len(set(ids)), 1)
        self.assertEqual(self.broker.counts()["queued"], 1)


if __name__ == "__main__":
    unittest.main()
