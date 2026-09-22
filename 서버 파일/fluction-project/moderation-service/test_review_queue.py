import asyncio
import unittest
from review_queue import ReviewQueue, ReviewQueueBusy


class QueueTests(unittest.IsolatedAsyncioTestCase):
    async def test_priority_and_capacity(self):
        queue = ReviewQueue(1, capacity=2)
        release = asyncio.Event()
        order = []
        async def first():
            await release.wait()
        async def record(label):
            order.append(label)
            return label
        active = asyncio.create_task(queue.run(0, first))
        await asyncio.sleep(0)
        low = asyncio.create_task(queue.run(1, lambda: record("low")))
        high = asyncio.create_task(queue.run(20, lambda: record("high")))
        await asyncio.sleep(0)
        with self.assertRaises(ReviewQueueBusy):
            await queue.run(100, lambda: record("overflow"))
        release.set()
        await asyncio.gather(active, low, high)
        self.assertEqual(order, ["high", "low"])
        self.assertEqual(queue.active, 0)

    async def test_timeout_does_not_leak(self):
        queue = ReviewQueue(1, wait_seconds=0.02)
        release = asyncio.Event()
        active = asyncio.create_task(queue.run(0, release.wait))
        await asyncio.sleep(0)
        with self.assertRaises(ReviewQueueBusy):
            await queue.run(1, release.wait)
        self.assertEqual(len(queue.waiters), 0)
        release.set()
        await active
        self.assertEqual(queue.active, 0)

    async def test_cancel_does_not_release_running_inference(self):
        queue = ReviewQueue(1)
        release = asyncio.Event()
        active = asyncio.create_task(queue.run(0, release.wait))
        await asyncio.sleep(0.01)
        active.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await active
        self.assertEqual(queue.active, 1)
        release.set()
        await asyncio.sleep(0.01)
        self.assertEqual(queue.active, 0)

    async def test_old_request_is_not_starved(self):
        queue = ReviewQueue(1)
        release = asyncio.Event()
        order = []
        active = asyncio.create_task(queue.run(0, release.wait))
        await asyncio.sleep(0)
        async def record(label):
            order.append(label)
        low = asyncio.create_task(queue.run(0, lambda: record("old")))
        high = asyncio.create_task(queue.run(99, lambda: record("new")))
        await asyncio.sleep(0)
        queue.waiters[0].enqueued_at -= 2
        release.set()
        await asyncio.gather(active, low, high)
        self.assertEqual(order, ["old", "new"])


if __name__ == "__main__":
    unittest.main()
