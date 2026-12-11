from __future__ import annotations

from fastapi import APIRouter

from app.deps import AppServices, CurrentUser
from app.schemas.chat import RetrievalSettingsCreate, RetrievalSettingsRead
from app.schemas.court_room import CourtArguments, CourtRoomHearing, CourtRoomToday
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
    summary="The Lead Judge sets the retrieval settings the hearing's AI answers everyone with",
)
async def save_retrieval(
    hearing_id: str, body: RetrievalSettingsCreate, services: AppServices, user: CurrentUser
) -> RetrievalSettingsRead:
    return await CourtRoomService(services).save_retrieval(hearing_id, body, user)


@router.post(
    "/hearings/{hearing_id}/end",
    response_model=CourtArguments,
    summary="End the hearing: merge every argument, in time order, into Court Proceedings",
)
async def end_hearing(hearing_id: str, services: AppServices, user: CurrentUser) -> CourtArguments:
    return await CourtRoomService(services).end_hearing(hearing_id, user)
