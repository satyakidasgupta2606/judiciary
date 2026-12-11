from __future__ import annotations

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app import config
from app.core.errors import AppError
from app.deps import AppServices, CurrentUser
from app.repositories.cases import CaseRepository
from app.repositories.judges import JudgeRepository
from app.repositories.roster import RosterRepository
from app.schemas.roster import HearingCreate, HearingRead, HearingReschedule, HearingUpdate
from app.services.roster import RosterService

router = APIRouter(prefix="/roster", tags=["roster"])


def _service(services: AppServices) -> RosterService:
    return RosterService(RosterRepository(services.db), JudgeRepository(services.db), CaseRepository(services.db))


@router.get("", response_model=list[HearingRead], summary="Hearings in a month, on one date, or of one case")
async def list_hearings(
    services: AppServices,
    user: CurrentUser,  # noqa: ARG001 -- signed-in users only
    month: Annotated[str | None, Query(pattern=config.ROSTER_MONTH_PATTERN, description="YYYY-MM")] = None,
    date: Annotated[dt.date | None, Query(description="YYYY-MM-DD")] = None,
    case_id: Annotated[
        str | None, Query(min_length=1, max_length=config.ROSTER_CASE_ID_MAX_CHARS, description="A saved case's id")
    ] = None,
) -> list[HearingRead]:
    if sum(value is not None for value in (month, date, case_id)) != 1:
        raise AppError(422, "month_date_or_case", "Give one of: a month, a date or a case.")
    service = _service(services)
    if case_id is not None:
        return await service.list_case(case_id)
    return await service.list_month(month) if month else await service.list_day(date)  # type: ignore[arg-type]


@router.post("", response_model=HearingRead, status_code=status.HTTP_201_CREATED, summary="Schedule a hearing")
async def schedule_hearing(body: HearingCreate, services: AppServices, user: CurrentUser) -> HearingRead:
    return await _service(services).schedule(body, user.email)


@router.put("/{hearing_id}", response_model=HearingRead, summary="Edit a scheduled hearing (not its case or date)")
async def update_hearing(hearing_id: str, body: HearingUpdate, services: AppServices, user: CurrentUser) -> HearingRead:
    return await _service(services).update(hearing_id, body, user.email)


@router.post(
    "/{hearing_id}/reschedule",
    response_model=HearingRead,
    status_code=status.HTTP_201_CREATED,
    summary="Reschedule: a new hearing; the earlier one is kept, marked rescheduled",
)
async def reschedule_hearing(
    hearing_id: str, body: HearingReschedule, services: AppServices, user: CurrentUser
) -> HearingRead:
    return await _service(services).reschedule(hearing_id, body, user.email)


@router.delete("/{hearing_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a hearing")
async def delete_hearing(hearing_id: str, services: AppServices, user: CurrentUser) -> Response:  # noqa: ARG001
    await _service(services).delete(hearing_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
