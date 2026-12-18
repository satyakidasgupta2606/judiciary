from __future__ import annotations

from fastapi import APIRouter

from app.deps import AppServices, CurrentUser
from app.schemas.chat import RetrievalSettingsCreate, RetrievalSettingsRead
from app.schemas.court_room import CourtArguments, CourtRoomHearing, CourtRoomToday, Floor, FloorCreate
from app.services.court_room import CourtRoomService

router = APIRouter(prefix="/court-room", tags=["court-room"])


@router.get("/today", response_model=CourtRoomToday, summary="Today's hearings where you are the Lead Judge")
async def get_today(services: AppServices, user: CurrentUser) -> CourtRoomToday:
    return await CourtRoomService(services).today(user.email)


@router.get(
    "/hearings/{hearing_id}",
    response_model=CourtRoomHearing,
    summary="One of today's hearings, for its Lead Judge, with the link to join",
)
async def get_hearing(hearing_id: str, services: AppServices, user: CurrentUser) -> CourtRoomHearing:
    return await CourtRoomService(services).hearing(hearing_id, user)


@router.put(
    "/hearings/{hearing_id}/retrieval",
    response_model=RetrievalSettingsRead,
    summary="The Lead Judge's own retrieval settings: the AI answers the Lead Judge's questions with them",
)
async def save_retrieval(
    hearing_id: str, body: RetrievalSettingsCreate, services: AppServices, user: CurrentUser
) -> RetrievalSettingsRead:
    return await CourtRoomService(services).save_retrieval(hearing_id, body, user)


@router.put(
    "/hearings/{hearing_id}/floor",
    response_model=Floor | None,
    summary="The Lead Judge calls on an advocate (their page highlights their name); no name ends it",
)
async def call_on(hearing_id: str, body: FloorCreate, services: AppServices, user: CurrentUser) -> Floor | None:
    return await CourtRoomService(services).call_on(hearing_id, body, user)


@router.post(
    "/hearings/{hearing_id}/end",
    response_model=CourtArguments,
    summary="End the hearing: merge every argument, in time order, into Court Proceedings",
)
async def end_hearing(hearing_id: str, services: AppServices, user: CurrentUser) -> CourtArguments:
    return await CourtRoomService(services).end_hearing(hearing_id, user)
