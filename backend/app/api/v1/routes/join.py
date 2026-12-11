"""The hearing page for its bench and advocates: sign-in needed, not the allowlist. Each route
lets an account in only if its email is a bench judge's or an advocate's on the case, and only
on the hearing day; the link's token says which hearing."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, File, Form, Path, Query, UploadFile, WebSocket
from fastapi.responses import StreamingResponse

from app import config
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.deps import AppServices, SignedInUser
from app.schemas.court_room import CourtArgumentCreate, CourtArguments, CourtMessage, CourtMessageCreate, JoinInfo
from app.schemas.documents import DocumentRead, FolderRead
from app.services.court_room import CourtRoomService
from app.services.live_dictation import LiveDictation
from app.services.transcription import get_base_content_type

from ._util import build_streaming_file_response

router = APIRouter(prefix="/join", tags=["join"])
JoinToken = Annotated[str, Path(min_length=16, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]
join_rate_limiter = RateLimiter(config.JOIN_RATE_LIMIT_PER_MINUTE)


@router.get("/{token}", response_model=JoinInfo, summary="The hearing, and who you are in it")
async def get_join_info(token: JoinToken, services: AppServices, user: SignedInUser) -> JoinInfo:
    join_rate_limiter.check(user.id)
    return await CourtRoomService(services).join_info(token, user)


@router.post("/{token}", response_model=JoinInfo, summary="Join: marks you present")
async def join_hearing(token: JoinToken, services: AppServices, user: SignedInUser) -> JoinInfo:
    join_rate_limiter.check(user.id)
    return await CourtRoomService(services).join(token, user)


@router.get("/{token}/folders", response_model=list[FolderRead], summary="The case's document folders")
async def list_folders(token: JoinToken, services: AppServices, user: SignedInUser) -> list[FolderRead]:
    return await CourtRoomService(services).list_folders(token, user)


@router.get("/{token}/documents", response_model=list[DocumentRead], summary="The case's documents in one folder")
async def list_documents(
    token: JoinToken,
    services: AppServices,
    user: SignedInUser,
    category: Annotated[str, Query(min_length=1, max_length=config.FOLDER_NAME_MAX_CHARS)],
) -> list[DocumentRead]:
    return await CourtRoomService(services).list_documents(token, user, category)


@router.get(
    "/{token}/documents/{category}/{filename}",
    response_class=StreamingResponse,
    summary="Open one of the case's documents",
)
async def download_document(
    token: JoinToken, services: AppServices, user: SignedInUser, category: str, filename: str
) -> StreamingResponse:
    stream, media_type = await CourtRoomService(services).open_document(token, user, category, filename)
    return build_streaming_file_response(stream, filename, media_type)


@router.get("/{token}/arguments", response_model=CourtArguments, summary="Arguments recorded in the hearing")
async def list_arguments(token: JoinToken, services: AppServices, user: SignedInUser) -> CourtArguments:
    return await CourtRoomService(services).list_arguments(token, user)


@router.post(
    "/{token}/arguments",
    response_model=CourtArguments,
    summary="Record an argument (typed, or dictated with its recording); merged at the end of the hearing",
)
async def add_argument(
    token: JoinToken,
    services: AppServices,
    user: SignedInUser,
    argument_id: Annotated[uuid.UUID, Form(alias="id")],
    text: Annotated[str, Form(min_length=1, max_length=config.ARGUMENT_MAX_CHARS)],
    audio: Annotated[UploadFile | None, File(description="The recording made while dictating")] = None,
) -> CourtArguments:
    join_rate_limiter.check(user.id)
    recording = None
    if audio is not None:
        content_type = get_base_content_type(audio.content_type)
        if content_type not in config.ALLOWED_AUDIO_TYPES:
            raise AppError(415, "unsupported_audio", "The recording's format isn't supported.")
        data = await audio.read(config.ARGUMENT_AUDIO_MAX_BYTES + 1)
        if len(data) > config.ARGUMENT_AUDIO_MAX_BYTES:
            raise AppError(413, "recording_too_large", "The recording is too long: save it in shorter parts.")
        recording = (data, content_type) if data else None
    if not text.strip():
        raise AppError(422, "empty_argument", "Speak or type the argument first.")
    body = CourtArgumentCreate(id=argument_id, text=text)
    return await CourtRoomService(services).add_argument(token, user, body, recording)


@router.get(
    "/{token}/arguments/{argument_id}/audio",
    response_class=StreamingResponse,
    summary="Play an argument's recording",
)
async def get_argument_audio(
    token: JoinToken, argument_id: str, services: AppServices, user: SignedInUser
) -> StreamingResponse:
    stream, media_type = await CourtRoomService(services).argument_audio(token, user, argument_id)
    return StreamingResponse(stream, media_type=media_type, headers={"Cache-Control": "private, no-store"})


@router.get("/{token}/messages", response_model=list[CourtMessage], summary="The hearing's conversation, oldest first")
async def list_messages(token: JoinToken, services: AppServices, user: SignedInUser) -> list[CourtMessage]:
    return await CourtRoomService(services).list_messages(token, user)


@router.post(
    "/{token}/messages",
    response_model=CourtMessage,
    summary="Ask in the hearing's conversation; the AI answers (charged to the Lead Judge)",
)
async def ask(token: JoinToken, body: CourtMessageCreate, services: AppServices, user: SignedInUser) -> CourtMessage:
    services.llm_rate_limiter.check(user.id)
    return await CourtRoomService(services).ask(token, user, body)


@router.websocket("/{token}/live-dictation")
async def live_dictation(websocket: WebSocket, token: str) -> None:
    """Dictate with Gemini live: audio in, words out (protocol in app/services/live_dictation.py)."""
    if not (16 <= len(token) <= 64) or not token.replace("-", "").replace("_", "").isalnum():
        await websocket.close(code=1008)
        return
    await LiveDictation(websocket.app.state.services, websocket, token).run()
