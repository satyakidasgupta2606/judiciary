from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query

from app import config
from app.deps import ActiveCase, AppServices, CurrentUser
from app.schemas.jobs import JobRead

from ._util import to_job_read

router = APIRouter(tags=["jobs"])

JobId = Annotated[
    str,
    Path(
        min_length=config.RESOURCE_ID_MIN_CHARS,
        max_length=config.RESOURCE_ID_MAX_CHARS,
        pattern=config.RESOURCE_ID_PATTERN,
    ),
]


@router.get("/jobs/{job_id}", response_model=JobRead, summary="Job status / progress / result")
async def get_job(job_id: JobId, services: AppServices, user: CurrentUser) -> JobRead:
    return to_job_read(await services.job_runner.get(job_id, user.id))


@router.post("/jobs/{job_id}/cancel", response_model=JobRead, summary="Ask a running job to stop")
async def cancel_job(job_id: JobId, services: AppServices, user: CurrentUser) -> JobRead:
    return to_job_read(await services.job_runner.cancel(job_id, user.id))


@router.get("/cases/{case_id}/jobs", response_model=list[JobRead], summary="Your recent jobs for this case")
async def list_case_jobs(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    is_active: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=config.PAGE_SIZE_MAX)] = config.PAGE_SIZE_DEFAULT,
) -> list[JobRead]:
    records = await services.job_runner.list_for_case(user.id, case.id)
    if is_active:
        records = [record for record in records if record.get("status") in config.JOB_ACTIVE_STATUSES]
    return [to_job_read(record) for record in records[:limit]]
