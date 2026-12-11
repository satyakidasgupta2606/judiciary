from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query, Request, status
from fastapi.responses import Response, StreamingResponse

from app import config
from app.deps import ActiveCase, AppServices, CurrentUser, RequireLlmQuota
from app.schemas.chat import MaterialRead, TurnCreate, TurnPassagesRead, TurnPromptRead, TurnRead
from app.schemas.common import Page
from app.services.cases import format_case_block
from app.services.chat import ChatService
from app.services.material import MaterialService, choose_material
from app.services.pdf_export import render_turn_pdf
from app.services.sse import add_heartbeats

from ._util import build_file_response

router = APIRouter(prefix="/cases/{case_id}/turns", tags=["turns"])
TurnId = Annotated[
    str,
    Path(
        min_length=config.RESOURCE_ID_MIN_CHARS,
        max_length=config.RESOURCE_ID_MAX_CHARS,
        pattern=config.RESOURCE_ID_PATTERN,
    ),
]


@router.get(
    "/material",
    response_model=MaterialRead,
    summary="How much text the chosen folders hold, and whether Automatic sends it all or searches",
)
async def get_material(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    categories: Annotated[list[str], Query(min_length=1, max_length=config.QUESTION_CATEGORY_MAX_COUNT)],
) -> MaterialRead:
    material = MaterialService(services, case, user)
    summary = await material.summarize(categories)
    saved = await material.find_summaries(categories)
    return MaterialRead(
        total_chars=summary.total_chars,
        document_count=summary.document_count,
        uncounted_count=summary.uncounted_count,
        automatic_sends=choose_material("auto", summary),
        send_all_under_chars=config.SEND_ALL_UNDER_CHARS,
        send_all_max_chars=config.SEND_ALL_MAX_CHARS,
        summary_count=len(saved.document_ids),
        unsummarized_count=len(saved.missing),
    )


@router.get("", response_model=Page[TurnRead], summary="The conversation for this case, newest first")
async def list_turns(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=config.PAGE_SIZE_MAX)] = config.PAGE_SIZE_DEFAULT,
    cursor: Annotated[str | None, Query(max_length=config.CURSOR_MAX_CHARS)] = None,
) -> Page[TurnRead]:
    return await ChatService(services, case, user).list_turns(limit, cursor)


@router.post(
    "/stream",
    dependencies=[RequireLlmQuota],
    summary="Ask the assistant (SSE: status, sources, token, done | error events)",
    response_class=StreamingResponse,
)
async def stream_turn(
    body: TurnCreate, request: Request, case: ActiveCase, services: AppServices, user: CurrentUser
) -> StreamingResponse:
    service = ChatService(services, case, user)
    plan = await service.prepare_stream(body)
    return StreamingResponse(
        add_heartbeats(service.stream_answer(body, plan, request), config.SSE_HEARTBEAT_SECONDS),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.delete("/{turn_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one question and answer")
async def delete_turn(turn_id: TurnId, case: ActiveCase, services: AppServices, user: CurrentUser) -> None:
    await ChatService(services, case, user).delete_turn(turn_id)


@router.get(
    "/{turn_id}/passages",
    response_model=TurnPassagesRead,
    summary="Every passage the search found for one answer, with its similarity, MMR pick and rank score",
)
async def get_passages(case: ActiveCase, services: AppServices, user: CurrentUser, turn_id: str) -> TurnPassagesRead:
    return await ChatService(services, case, user).get_passages(turn_id)


@router.get("/{turn_id}/prompt", response_model=TurnPromptRead, summary="The prompt sent to the model for one answer")
async def get_turn_prompt(
    turn_id: TurnId, case: ActiveCase, services: AppServices, user: CurrentUser
) -> TurnPromptRead:
    return await ChatService(services, case, user).get_prompt(turn_id)


@router.get("/{turn_id}/pdf", summary="Download one question and answer as a PDF")
async def get_turn_pdf(turn_id: TurnId, case: ActiveCase, services: AppServices, user: CurrentUser) -> Response:
    turn = await ChatService(services, case, user).get_turn(turn_id)
    data = render_turn_pdf(
        case_block=format_case_block(case.record),
        model_label=turn.model_label or "",
        question=turn.question,
        answer=turn.answer,
        generated_at=turn.answered_at or turn.created_at,
    )
    timestamp = (turn.answered_at or turn.created_at or "answer").replace(":", "-").replace(".", "-")
    return build_file_response(data, f"question-{timestamp}.pdf", "application/pdf")
