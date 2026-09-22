"""Bounded, fair admission for CPU inference; no model dependency."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Awaitable, Callable, TypeVar

T = TypeVar("T")


class ReviewQueueBusy(Exception):
    pass


@dataclass
class Waiter:
    ready: asyncio.Future
    priority: int
    enqueued_at: float
    sequence: int


class ReviewQueue:
    def __init__(self, concurrency: int, capacity: int = 16, wait_seconds: float = 3.0):
        self.concurrency = max(1, concurrency)
        self.capacity = max(1, capacity)
        self.wait_seconds = max(0.01, wait_seconds)
        self.active = 0
        self.waiters: list[Waiter] = []
        self.sequence = 0
        self.rejected = 0

    def _grant(self):
        loop = asyncio.get_running_loop()
        self.waiters = [item for item in self.waiters if not item.ready.done()]
        while self.active < self.concurrency and self.waiters:
            # Waiting at least one second outranks new arrivals, irrespective
            # of risk score. Scores never change the eventual model decision.
            aged = [item for item in self.waiters if loop.time() - item.enqueued_at >= 1.0]
            item = min(aged, key=lambda w: w.sequence) if aged else min(
                self.waiters, key=lambda w: (-w.priority, w.sequence))
            self.waiters.remove(item)
            self.active += 1
            item.ready.set_result(None)

    def _release(self):
        self.active -= 1
        self._grant()

    async def _acquire(self, priority: int):
        self._grant()
        if self.active < self.concurrency:
            self.active += 1
            return
        if len(self.waiters) >= self.capacity:
            self.rejected += 1
            raise ReviewQueueBusy("Review queue is full")
        loop = asyncio.get_running_loop()
        self.sequence += 1
        item = Waiter(loop.create_future(), max(0, min(100, priority)), loop.time(), self.sequence)
        self.waiters.append(item)
        try:
            await asyncio.wait_for(asyncio.shield(item.ready), self.wait_seconds)
        except BaseException as error:
            if item in self.waiters:
                self.waiters.remove(item)
                item.ready.cancel()
            elif item.ready.done() and not item.ready.cancelled():
                self._release()
            if isinstance(error, TimeoutError):
                self.rejected += 1
                raise ReviewQueueBusy("Review queue wait expired") from error
            raise

    async def run(self, priority: int, work: Callable[[], Awaitable[T]]) -> T:
        await self._acquire(priority)
        try:
            task = asyncio.create_task(work())
        except BaseException:
            self._release()
            raise

        def finished(done: asyncio.Task):
            self._release()
            if not done.cancelled():
                done.exception()  # Observe failures even after caller disconnects.

        task.add_done_callback(finished)
        # Cancelling HTTP waiting must not free the slot while to_thread still
        # occupies a CPU inference worker.
        return await asyncio.shield(task)
