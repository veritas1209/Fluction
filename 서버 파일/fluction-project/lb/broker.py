"""Small persistent priority queue used by the Fluction load balancer.

This intentionally uses only Python's standard library. SQLite WAL provides
durability and concurrent readers while BEGIN IMMEDIATE makes claiming a job
atomic when more than one scheduler process is introduced later.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator
from queue_estimate import estimate_wait


TERMINAL_STATES = ("done", "failed", "cancelled")


class QueueFullError(RuntimeError):
    pass


class IdempotencyConflictError(RuntimeError):
    pass


@dataclass(frozen=True)
class Job:
    id: str
    prompt: dict[str, Any]
    asset_ids: list[str]
    priority: int
    state: str
    assigned_node: str | None
    attempts: int
    created_at: float
    updated_at: float
    result: dict[str, Any] | None = None
    error: str | None = None
    request_key: str | None = None
    request_fingerprint: str | None = None


class MiniBroker:
    """SQLite-backed job queue with Redis-like enqueue/claim/result operations."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._initialize()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA busy_timeout=5000")
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            yield connection
        finally:
            connection.close()

    def _initialize(self) -> None:
        with self._lock, self._connect() as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA synchronous=NORMAL")
            connection.execute("PRAGMA auto_vacuum=INCREMENTAL")
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    prompt_json TEXT NOT NULL,
                    asset_ids_json TEXT NOT NULL DEFAULT '[]',
                    priority INTEGER NOT NULL DEFAULT 0,
                    state TEXT NOT NULL CHECK (
                        state IN ('queued', 'running', 'done', 'failed', 'cancelled')
                    ),
                    assigned_node TEXT,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    result_json TEXT,
                    error TEXT,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    request_key TEXT,
                    request_fingerprint TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_jobs_schedule
                    ON jobs(state, priority DESC, created_at ASC);
                CREATE INDEX IF NOT EXISTS idx_jobs_cleanup
                    ON jobs(state, updated_at ASC);
                """
            )
            columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(jobs)").fetchall()
            }
            if "asset_ids_json" not in columns:
                connection.execute(
                    "ALTER TABLE jobs ADD COLUMN asset_ids_json TEXT NOT NULL DEFAULT '[]'"
                )
            if "request_key" not in columns:
                connection.execute("ALTER TABLE jobs ADD COLUMN request_key TEXT")
            if "request_fingerprint" not in columns:
                connection.execute("ALTER TABLE jobs ADD COLUMN request_fingerprint TEXT")
            connection.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_request_key "
                "ON jobs(request_key) WHERE request_key IS NOT NULL"
            )

    @staticmethod
    def _row_to_job(row: sqlite3.Row) -> Job:
        return Job(
            id=row["id"],
            prompt=json.loads(row["prompt_json"]),
            asset_ids=json.loads(row["asset_ids_json"] or "[]"),
            priority=row["priority"],
            state=row["state"],
            assigned_node=row["assigned_node"],
            attempts=row["attempts"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            result=json.loads(row["result_json"]) if row["result_json"] else None,
            error=row["error"],
            request_key=row["request_key"],
            request_fingerprint=row["request_fingerprint"],
        )

    def estimated_wait(self, slots: int) -> int | None:
        with self._connect() as connection:
            active = connection.execute("SELECT * FROM jobs WHERE state IN ('queued','running')").fetchall()
            done = connection.execute("SELECT * FROM jobs WHERE state='done' ORDER BY updated_at DESC LIMIT 100").fetchall()
        def view(row):
            return {'state': row['state'], 'priority': row['priority'], 'created_at': row['created_at'],
                    'updated_at': row['updated_at'], 'prompt': json.loads(row['prompt_json']),
                    'result': json.loads(row['result_json']) if row['result_json'] else None}
        return estimate_wait([view(r) for r in active], [view(r) for r in done], slots, time.time())

    def enqueue(
        self,
        prompt: dict[str, Any],
        priority: int = 0,
        max_active: int | None = None,
        asset_ids: list[str] | None = None,
        request_key: str | None = None,
        request_fingerprint: str | None = None,
    ) -> Job:
        now = time.time()
        job_id = uuid.uuid4().hex
        prompt_json = json.dumps(prompt, ensure_ascii=False, separators=(",", ":"))
        asset_ids_json = json.dumps(asset_ids or [], separators=(",", ":"))
        with self._lock, self._connect() as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                if request_key is not None:
                    existing = connection.execute(
                        "SELECT * FROM jobs WHERE request_key = ?", (request_key,)
                    ).fetchone()
                    if existing is not None:
                        if existing["request_fingerprint"] != request_fingerprint:
                            connection.execute("ROLLBACK")
                            raise IdempotencyConflictError(
                                "Idempotency key was already used for a different request"
                            )
                        connection.execute("COMMIT")
                        return self._row_to_job(existing)
                if max_active is not None:
                    active = connection.execute(
                        "SELECT COUNT(*) FROM jobs WHERE state IN ('queued', 'running')"
                    ).fetchone()[0]
                    if active >= max_active:
                        connection.execute("ROLLBACK")
                        raise QueueFullError("Generation queue is full")
                connection.execute(
                    """
                    INSERT INTO jobs (
                        id, prompt_json, asset_ids_json, priority,
                        state, created_at, updated_at, request_key, request_fingerprint
                    ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)
                    """,
                    (
                        job_id,
                        prompt_json,
                        asset_ids_json,
                        max(0, min(100, int(priority))),
                        now,
                        now,
                        request_key,
                        request_fingerprint,
                    ),
                )
                connection.execute("COMMIT")
            except (QueueFullError, IdempotencyConflictError):
                raise
            except Exception:
                connection.execute("ROLLBACK")
                raise
        return self.get(job_id)  # type: ignore[return-value]

    def claim(self, node_id: str, engine: str | None = None) -> Job | None:
        """Atomically claim the highest-priority oldest queued job."""
        now = time.time()
        with self._lock, self._connect() as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                engine_filter = ''
                if engine == 'flux3':
                    engine_filter = " AND json_extract(prompt_json, '$.__fluction_flux3__.version') = 1"
                elif engine == 'flux2':
                    engine_filter = " AND COALESCE(json_extract(prompt_json, '$.__fluction_flux3__.version'), 0) != 1"
                row = connection.execute(
                    """
                    SELECT * FROM jobs
                    WHERE state = 'queued'
                    """ + engine_filter + """
                    ORDER BY priority DESC, created_at ASC
                    LIMIT 1
                    """
                ).fetchone()
                if row is None:
                    connection.execute("COMMIT")
                    return None
                connection.execute(
                    """
                    UPDATE jobs
                    SET state = 'running', assigned_node = ?,
                        attempts = attempts + 1, updated_at = ?
                    WHERE id = ? AND state = 'queued'
                    """,
                    (node_id, now, row["id"]),
                )
                updated = connection.execute(
                    "SELECT * FROM jobs WHERE id = ?", (row["id"],)
                ).fetchone()
                connection.execute("COMMIT")
                return self._row_to_job(updated)
            except Exception:
                connection.execute("ROLLBACK")
                raise

    def complete(self, job_id: str, result: dict[str, Any]) -> bool:
        result_json = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
        return self._transition(job_id, "done", result_json=result_json)

    def fail(self, job_id: str, error: str) -> bool:
        return self._transition(job_id, "failed", error=error[:500])

    def cancel_queued(self, job_id: str) -> bool:
        return self._transition(job_id, "cancelled", only_state="queued")

    def _transition(
        self,
        job_id: str,
        state: str,
        *,
        only_state: str = "running",
        result_json: str | None = None,
        error: str | None = None,
    ) -> bool:
        with self._lock, self._connect() as connection:
            cursor = connection.execute(
                """
                UPDATE jobs
                SET state = ?, result_json = ?, error = ?, updated_at = ?
                WHERE id = ? AND state = ?
                """,
                (state, result_json, error, time.time(), job_id, only_state),
            )
            return cursor.rowcount == 1

    def get(self, job_id: str) -> Job | None:
        with self._lock, self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM jobs WHERE id = ?", (job_id,)
            ).fetchone()
        return self._row_to_job(row) if row else None

    def get_by_request_key(self, request_key: str) -> Job | None:
        with self._lock, self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM jobs WHERE request_key = ?", (request_key,)
            ).fetchone()
        return self._row_to_job(row) if row else None

    def counts(self) -> dict[str, int]:
        result = {state: 0 for state in ("queued", "running", *TERMINAL_STATES)}
        with self._lock, self._connect() as connection:
            rows = connection.execute(
                "SELECT state, COUNT(*) AS count FROM jobs GROUP BY state"
            ).fetchall()
        for row in rows:
            result[row["state"]] = row["count"]
        return result

    def oldest_queued_age(self, now: float | None = None) -> float:
        with self._lock, self._connect() as connection:
            row = connection.execute(
                "SELECT MIN(created_at) AS oldest FROM jobs WHERE state = 'queued'"
            ).fetchone()
        if row is None or row["oldest"] is None:
            return 0.0
        return max(0.0, (now if now is not None else time.time()) - row["oldest"])

    def recover_running(self) -> int:
        """Return interrupted jobs to the queue after an LB restart."""
        with self._lock, self._connect() as connection:
            cursor = connection.execute(
                """
                UPDATE jobs
                SET state = 'queued', assigned_node = NULL, updated_at = ?
                WHERE state = 'running'
                """,
                (time.time(),),
            )
            return cursor.rowcount

    def prune(self, older_than: float) -> int:
        placeholders = ",".join("?" for _ in TERMINAL_STATES)
        with self._lock, self._connect() as connection:
            cursor = connection.execute(
                f"DELETE FROM jobs WHERE state IN ({placeholders}) AND updated_at < ?",
                (*TERMINAL_STATES, older_than),
            )
            deleted = cursor.rowcount
            if deleted:
                connection.execute("PRAGMA wal_checkpoint(PASSIVE)")
                connection.execute("PRAGMA incremental_vacuum(2000)")
            return deleted

    def storage_bytes(self) -> int:
        return sum(
            candidate.stat().st_size
            for candidate in (
                self.path,
                Path(f"{self.path}-wal"),
                Path(f"{self.path}-shm"),
            )
            if candidate.exists()
        )
