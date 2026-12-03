"""Long-running work as jobs: start -> poll -> cancel (React polls GET /jobs/{id}).

Job state lives in Firestore so any request can read it; the work itself runs
as an asyncio task in this process. That needs Cloud Run with one instance and
CPU always allocated (`--max-instances 1 --no-cpu-throttling`); move execution
to Cloud Tasks / a worker before scaling out.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from app import config
from app.core.errors import AppError
from app.repositories.base import get_utc_now
from app.repositories.jobs import JobRepository

logger = logging.getLogger(__name__)


class JobCancelledError(Exception):
    pass


@dataclass
class JobContext:
    job_id: str
    repo: JobRepository
    cancel_event: asyncio.Event
    warnings: list[str] = field(default_factory=list)

    async def report_progress(self, step: int, total: int, label: str) -> None:
        """Report progress (also the heartbeat) and stop if cancel was requested."""
        record = await self.repo.get(self.job_id)
        if self.cancel_event.is_set() or (record or {}).get("is_cancel_requested"):
            raise JobCancelledError
        await self.repo.update(
            self.job_id,
            {"progress": {"step": step, "total": total, "label": label}, "updated_at": get_utc_now()},
        )

    def raise_if_cancelled(self) -> None:
        if self.cancel_event.is_set():
            raise JobCancelledError


Work = Callable[[JobContext], Awaitable[dict[str, Any]]]


def build_job_id(user_id: str, idempotency_key: str | None) -> str:
    """Same user + same Idempotency-Key -> same job (a retried POST is not run twice)."""
    if idempotency_key:
        return uuid.uuid5(uuid.NAMESPACE_URL, f"job:{user_id}:{idempotency_key}").hex
    return uuid.uuid4().hex


class JobRunner:
    def __init__(self, repo: JobRepository, *, max_runtime_seconds: int, stale_after_seconds: int) -> None:
        self._repo = repo
        self._max_runtime = max_runtime_seconds
        self._stale_after = stale_after_seconds
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._cancel: dict[str, asyncio.Event] = {}

    async def submit(
        self, *, job_id: str, user_id: str, case_id: str, job_type: str, params: dict[str, Any], work: Work
    ) -> dict[str, Any]:
        now = get_utc_now()
        record = {
            "user_id": user_id,
            "case_id": case_id,
            "type": job_type,
            "params": params,
            "status": "queued",
            "progress": {"step": 0, "total": 0, "label": "Queued"},
            "result": None,
            "error": None,
            "is_cancel_requested": False,
            "created_at": now,
            "updated_at": now,
        }
        if not await self._repo.create(job_id, record):
            existing = await self._repo.get(job_id)
            if existing is None or existing.get("user_id") != user_id:
                raise AppError(409, "conflict", "This request id is already in use.")
            if existing.get("params") != params:
                raise AppError(409, "idempotency_key_reused", "Idempotency-Key was reused with a different request.")
            return existing
        event = asyncio.Event()
        self._cancel[job_id] = event
        self._tasks[job_id] = asyncio.create_task(self._run_job(job_id, work, event), name=f"job:{job_id}")
        return {**record, "id": job_id}

    async def _run_job(self, job_id: str, work: Work, event: asyncio.Event) -> None:
        job = JobContext(job_id, self._repo, event)
        await self._repo.update(job_id, {"status": "running", "updated_at": get_utc_now()})
        try:
            result = await asyncio.wait_for(work(job), timeout=self._max_runtime)
            if job.warnings:
                result = {**result, "warnings": job.warnings}
            await self._finish(job_id, "done", result=result)
        except JobCancelledError:
            await self._finish(job_id, "cancelled", result={"warnings": job.warnings} if job.warnings else None)
        except TimeoutError:
            await self._finish(
                job_id, "error", error={"code": "job_timeout", "message": "The job took too long and was stopped."}
            )
        except AppError as error:
            detail: dict[str, Any] = error.detail if isinstance(error.detail, dict) else {}
            await self._finish(
                job_id, "error", error={"code": detail.get("code", "job_failed"), "message": detail.get("message", "")}
            )
        except Exception:
            logger.exception("Job failed", extra={"fields": {"job_id": job_id}})
            await self._finish(
                job_id, "error", error={"code": "job_failed", "message": "The job failed. Please try again."}
            )
        finally:
            self._tasks.pop(job_id, None)
            self._cancel.pop(job_id, None)

    async def _finish(
        self, job_id: str, status: str, *, result: dict[str, Any] | None = None, error: dict[str, str] | None = None
    ) -> None:
        try:
            await self._repo.update(
                job_id, {"status": status, "result": result, "error": error, "updated_at": get_utc_now()}
            )
        except Exception:
            logger.exception("Could not record job outcome", extra={"fields": {"job_id": job_id}})

    async def get(self, job_id: str, user_id: str) -> dict[str, Any]:
        record = await self._repo.get(job_id)
        if record is None or record.get("user_id") != user_id:
            raise AppError(404, "not_found", "Job not found.")  # never reveal other users' jobs
        return await self._mark_if_stale(record)

    async def _mark_if_stale(self, record: dict[str, Any]) -> dict[str, Any]:
        if record.get("status") not in config.JOB_ACTIVE_STATUSES or record["id"] in self._tasks:
            return record
        updated = datetime.fromisoformat(record.get("updated_at") or record["created_at"])
        if (datetime.now(UTC) - updated).total_seconds() < self._stale_after:
            return record
        error = {
            "code": "job_interrupted",
            "message": "The server restarted while this job was running. Please start it again.",
        }
        await self._repo.update(record["id"], {"status": "error", "error": error, "updated_at": get_utc_now()})
        return {**record, "status": "error", "error": error}

    async def cancel(self, job_id: str, user_id: str) -> dict[str, Any]:
        record = await self.get(job_id, user_id)
        if record.get("status") in config.JOB_ACTIVE_STATUSES:
            await self._repo.update(job_id, {"is_cancel_requested": True, "updated_at": get_utc_now()})
            if event := self._cancel.get(job_id):
                event.set()
            record = {**record, "is_cancel_requested": True}
        return record

    async def list_for_case(self, user_id: str, case_id: str) -> list[dict[str, Any]]:
        records = [await self._mark_if_stale(r) for r in await self._repo.list_for_case(user_id, case_id)]
        records.sort(key=lambda r: r.get("created_at") or "", reverse=True)
        return records

    async def shutdown(self) -> None:
        for job_id, task in list(self._tasks.items()):
            task.cancel()
            await self._finish(
                job_id,
                "error",
                error={"code": "job_interrupted", "message": "The server restarted. Please start the job again."},
            )
