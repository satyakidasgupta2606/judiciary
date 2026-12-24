from __future__ import annotations

from typing import Any, Literal

from app.schemas.common import ReadModel

JobStatus = Literal["queued", "running", "done", "error", "cancelled"]
JobType = Literal[
    "embed_document", "embed_pending", "reembed_all", "analyze_judgement", "clean_document", "draft_writ_petition"
]


class JobProgress(ReadModel):
    step: int = 0
    total: int = 0
    label: str = ""


class JobError(ReadModel):
    code: str
    message: str


class JobRead(ReadModel):
    id: str
    type: JobType
    case_id: str
    status: JobStatus
    progress: JobProgress = JobProgress()
    result: dict[str, Any] | None = None
    error: JobError | None = None
    created_at: str
    updated_at: str
