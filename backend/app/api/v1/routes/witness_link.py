"""The witness's page in a cross-examination: opened from the link the Lead Judge gives the
witness (no sign-in; the link is the key, and works only while that cross-examination is the
hearing's). The witness answers in their own words only: there is no AI here."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Request
from fastapi.responses import StreamingResponse

from app import config
from app.core.rate_limit import RateLimiter
from app.deps import AppServices
from app.schemas.court_room import WitnessAnswerCreate, WitnessView
from app.services.cross_exam import CrossExamService
from app.services.hearing_events import hearing_hub

router = APIRouter(prefix="/witness", tags=["witness"])
WitnessToken = Annotated[str, Path(min_length=32, max_length=130, pattern=r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$")]
witness_rate_limiter = RateLimiter(config.JOIN_RATE_LIMIT_PER_MINUTE)


def _caller(request: Request, token: str) -> str:
    return f"{request.client.host if request.client else '-'}:{token[-8:]}"


@router.get("/{token}", response_model=WitnessView, summary="The cross-examination, for the witness")
async def get_witness_view(token: WitnessToken, request: Request, services: AppServices) -> WitnessView:
    witness_rate_limiter.check(_caller(request, token))
    return await CrossExamService(services).witness_view(token)


@router.post("/{token}/answers", response_model=WitnessView, summary="The witness's answer, in their own words")
async def answer(
    token: WitnessToken, body: WitnessAnswerCreate, request: Request, services: AppServices
) -> WitnessView:
    witness_rate_limiter.check(_caller(request, token))
    return await CrossExamService(services).answer(token, body)


@router.get(
    "/{token}/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
    summary="Push: questions, answers and the AI's live words as they happen",
)
async def witness_events(token: WitnessToken, request: Request, services: AppServices) -> StreamingResponse:
    witness_rate_limiter.check(_caller(request, token))
    hearing_id, keep = await CrossExamService(services).witness_events(token)
    return StreamingResponse(
        hearing_hub.listen(hearing_id, request.is_disconnected, keep=keep),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
