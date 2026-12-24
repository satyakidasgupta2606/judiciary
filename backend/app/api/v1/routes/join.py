"""The hearing page for its bench and advocates: sign-in needed, not the allowlist. Each route
lets an account in only if its email is a bench judge's or an advocate's on the case, and only
on the hearing day; the link's token says which hearing."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, File, Form, Path, Query, Request, Response, UploadFile, WebSocket, status
from fastapi.responses import StreamingResponse

from app import config
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.deps import AppServices, SignedInUser
from app.schemas.chat import RetrievalSettingsCreate, RetrievalSettingsRead, TurnPassagesRead, TurnPromptRead
from app.schemas.court_room import (
    AiBriefRead,
    AiBriefUpdate,
    AiDraft,
    AiDraftCreate,
    BenchAiQuestionCreate,
    BenchAiReplyCreate,
    BenchQuestionCreate,
    BenchReplyCreate,
    BenchThread,
    CourtAiArgumentCreate,
    CourtArgumentCreate,
    CourtArguments,
    CourtMessage,
    CourtMessageCreate,
    HumanPointsRead,
    HumanPointsReview,
    HumanPointsUpdate,
    JoinInfo,
    RtcConfig,
    RtcPeerCreate,
    RtcPeers,
    RtcPeerUpdate,
    RtcSignal,
    SpeakingUpdate,
)
from app.schemas.documents import DocumentRead, FolderRead
from app.services.bench import BenchService
from app.services.court_room import CourtRoomService
from app.services.cross_exam import CrossExamService
from app.services.hearing_events import hearing_hub
from app.services.hearing_rtc import HearingRtcService
from app.services.human_points import HumanPointsService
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


@router.put(
    "/{token}/retrieval",
    response_model=RetrievalSettingsRead,
    summary="Your own retrieval settings: the AI answers your questions in this hearing with them",
)
async def save_my_retrieval(
    token: JoinToken, body: RetrievalSettingsCreate, services: AppServices, user: SignedInUser
) -> RetrievalSettingsRead:
    join_rate_limiter.check(user.id)
    return await CourtRoomService(services).save_my_retrieval(token, user, body)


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


@router.get(
    "/{token}/arguments/{argument_id}/prompt",
    response_model=TurnPromptRead,
    summary="The prompt an AI argument was made with (the one who pressed AI, and the Lead Judge)",
)
async def get_argument_prompt(
    token: JoinToken, argument_id: str, services: AppServices, user: SignedInUser
) -> TurnPromptRead:
    return await CourtRoomService(services).argument_prompt(token, user, argument_id)


@router.get(
    "/{token}/arguments/{argument_id}/passages",
    response_model=TurnPassagesRead,
    summary="Every passage the search found for an AI argument (the one who pressed AI, and the Lead Judge)",
)
async def get_argument_passages(
    token: JoinToken, argument_id: str, services: AppServices, user: SignedInUser
) -> TurnPassagesRead:
    return await CourtRoomService(services).argument_passages(token, user, argument_id)


@router.post(
    "/{token}/arguments/ai",
    response_model=CourtArguments,
    summary="The AI makes your next submission (your side, or the bench's questions), charged to the Lead Judge",
)
async def argue(
    token: JoinToken, body: CourtAiArgumentCreate, services: AppServices, user: SignedInUser
) -> CourtArguments:
    join_rate_limiter.check(user.id)
    return await CourtRoomService(services).argue(token, user, body)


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
    recording = await read_recording(audio)
    if not text.strip():
        raise AppError(422, "empty_argument", "Speak or type the argument first.")
    body = CourtArgumentCreate(id=argument_id, text=text)
    return await CourtRoomService(services).add_argument(token, user, body, recording)


async def read_recording(audio: UploadFile | None) -> tuple[bytes, str] | None:
    """A dictation's recording from the form, checked for type and size (None: none sent)."""
    if audio is None:
        return None
    content_type = get_base_content_type(audio.content_type)
    if content_type not in config.ALLOWED_AUDIO_TYPES:
        raise AppError(415, "unsupported_audio", "The recording's format isn't supported.")
    data = await audio.read(config.ARGUMENT_AUDIO_MAX_BYTES + 1)
    if len(data) > config.ARGUMENT_AUDIO_MAX_BYTES:
        raise AppError(413, "recording_too_large", "The recording is too long: save it in shorter parts.")
    return (data, content_type) if data else None


@router.post(
    "/{token}/cross-exam/questions",
    response_model=CourtArguments,
    summary="Cross Exam: the cross-examining advocate's own question (typed, or dictated with its recording)",
)
async def ask_witness(
    token: JoinToken,
    services: AppServices,
    user: SignedInUser,
    question_id: Annotated[uuid.UUID, Form(alias="id")],
    text: Annotated[str, Form(min_length=1, max_length=config.ARGUMENT_MAX_CHARS)],
    audio: Annotated[UploadFile | None, File(description="The recording made while dictating")] = None,
) -> CourtArguments:
    join_rate_limiter.check(user.id)
    recording = await read_recording(audio)
    if not text.strip():
        raise AppError(422, "empty_question", "Speak or type the question first.")
    body = CourtArgumentCreate(id=question_id, text=text)
    return await CrossExamService(services).ask(token, user, body, recording)


@router.post(
    "/{token}/cross-exam/questions/ai",
    response_model=CourtArguments,
    summary="Cross Exam: the AI puts the cross-examining advocate's next question (read aloud)",
)
async def ask_witness_with_ai(
    token: JoinToken, body: CourtAiArgumentCreate, services: AppServices, user: SignedInUser
) -> CourtArguments:
    join_rate_limiter.check(user.id)
    services.llm_rate_limiter.check(user.id)
    return await CrossExamService(services).ask_ai(token, user, body)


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


@router.get(
    "/{token}/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
    summary="Push: the hearing's changes as they happen (messages, arguments, who joined, ended)",
)
async def hearing_events(
    token: JoinToken,
    request: Request,
    services: AppServices,
    user: SignedInUser,
    peer: Annotated[
        str | None,
        Query(pattern=config.RTC_PEER_ID_PATTERN, description="This page's id for live audio/video"),
    ] = None,
) -> StreamingResponse:
    """One Server-Sent Events stream per open hearing page: who you are is checked once here,
    then each change is pushed to everyone (no polling, no reads per refresh). With `peer`, the
    page's audio/video connection messages come here too, and it leaves audio/video when it closes."""
    hearing_id = await CourtRoomService(services).hearing_events(token, user)
    return StreamingResponse(
        hearing_hub.listen(hearing_id, request.is_disconnected, peer),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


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


# ---- the bench's questions and the advocates' replies (BenchService) --------------------------


@router.get("/{token}/bench", response_model=BenchThread, summary="The bench's questions and the replies, oldest first")
async def get_bench(token: JoinToken, services: AppServices, user: SignedInUser) -> BenchThread:
    return await BenchService(services).thread(token, user)


@router.get(
    "/{token}/bench/{item_id}/prompt",
    response_model=TurnPromptRead,
    summary="The prompt an AI judge question was made with (everyone in the hearing)",
)
async def get_bench_prompt(token: JoinToken, item_id: str, services: AppServices, user: SignedInUser) -> TurnPromptRead:
    return TurnPromptRead.model_validate(await BenchService(services).ai_material(token, user, item_id, "prompt"))


@router.get(
    "/{token}/bench/{item_id}/passages",
    response_model=TurnPassagesRead,
    summary="Every passage the AI judge's search found for a question (everyone in the hearing)",
)
async def get_bench_passages(
    token: JoinToken, item_id: str, services: AppServices, user: SignedInUser
) -> TurnPassagesRead:
    return TurnPassagesRead.model_validate(await BenchService(services).ai_material(token, user, item_id, "passages"))


@router.post(
    "/{token}/bench/questions", response_model=BenchThread, summary="A judge's question or comment (Human judges)"
)
async def ask_bench_question(
    token: JoinToken, body: BenchQuestionCreate, services: AppServices, user: SignedInUser
) -> BenchThread:
    join_rate_limiter.check(user.id)
    return await BenchService(services).ask(token, user, body)


@router.post(
    "/{token}/bench/questions/ai",
    response_model=BenchThread,
    summary="The AI judge puts a question (AI judge window), charged to the Lead Judge",
)
async def ask_ai_bench_question(
    token: JoinToken, body: BenchAiQuestionCreate, services: AppServices, user: SignedInUser
) -> BenchThread:
    join_rate_limiter.check(user.id)
    return await BenchService(services).ask_ai(token, user, body)


@router.post(
    "/{token}/bench/questions/{question_id}/turn",
    response_model=BenchThread,
    summary="Reply: take the turn to reply (one advocate at a time)",
)
async def take_reply_turn(token: JoinToken, question_id: str, services: AppServices, user: SignedInUser) -> BenchThread:
    join_rate_limiter.check(user.id)
    return await BenchService(services).take_turn(token, user, question_id)


@router.delete(
    "/{token}/bench/questions/{question_id}/turn", response_model=BenchThread, summary="Give up your turn to reply"
)
async def give_up_reply_turn(
    token: JoinToken, question_id: str, services: AppServices, user: SignedInUser
) -> BenchThread:
    return await BenchService(services).give_up_turn(token, user, question_id)


@router.post(
    "/{token}/bench/questions/{question_id}/replies",
    response_model=BenchThread,
    summary="Send your reply (while you hold the turn)",
)
async def reply_to_bench(
    token: JoinToken, question_id: str, body: BenchReplyCreate, services: AppServices, user: SignedInUser
) -> BenchThread:
    join_rate_limiter.check(user.id)
    return await BenchService(services).reply(token, user, question_id, body)


@router.post(
    "/{token}/bench/questions/{question_id}/replies/ai",
    response_model=BenchThread,
    summary="AI: the AI answers the question for you at once (takes and frees your turn), charged to the Lead Judge",
)
async def ai_reply_to_bench(
    token: JoinToken, question_id: str, body: BenchAiReplyCreate, services: AppServices, user: SignedInUser
) -> BenchThread:
    join_rate_limiter.check(user.id)
    return await BenchService(services).reply_ai(token, user, question_id, body)


@router.post(
    "/{token}/bench/questions/{question_id}/replies/draft",
    response_model=AiDraft,
    summary="AI drafts your reply for you to edit (while you hold the turn), charged to the Lead Judge",
)
async def draft_bench_reply(
    token: JoinToken, question_id: str, body: AiDraftCreate, services: AppServices, user: SignedInUser
) -> AiDraft:
    join_rate_limiter.check(user.id)
    return await BenchService(services).draft_reply(token, user, question_id, body)


@router.post(
    "/{token}/order/draft",
    response_model=AiDraft,
    summary="AI drafts today's order for a judge to edit and save, charged to the Lead Judge",
)
async def draft_order(token: JoinToken, body: AiDraftCreate, services: AppServices, user: SignedInUser) -> AiDraft:
    join_rate_limiter.check(user.id)
    return await BenchService(services).draft_order(token, user, body)


@router.put(
    "/{token}/speaking",
    status_code=204,
    summary="Your words as you dictate an argument, shown live to everyone else (empty: you stopped)",
)
async def update_speaking(token: JoinToken, body: SpeakingUpdate, services: AppServices, user: SignedInUser) -> None:
    # No join rate limit: the page sends about one update a second while you speak.
    await CourtRoomService(services).speaking(token, user, body.text)


@router.get("/{token}/rtc", response_model=RtcConfig, summary="Live audio/video: how browsers find each other")
async def get_rtc_config(token: JoinToken, services: AppServices, user: SignedInUser) -> RtcConfig:
    return await HearingRtcService(services).get_config(token, user)


@router.post("/{token}/rtc/peers", response_model=RtcPeers, summary="Go on live audio/video; who else is on")
async def join_rtc(token: JoinToken, body: RtcPeerCreate, services: AppServices, user: SignedInUser) -> RtcPeers:
    return await HearingRtcService(services).join(token, user, body)


@router.put(
    "/{token}/rtc/peers/{peer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Your microphone or camera on or off (the others see it)",
)
async def update_rtc(
    token: JoinToken,
    peer_id: Annotated[str, Path(pattern=config.RTC_PEER_ID_PATTERN)],
    body: RtcPeerUpdate,
    services: AppServices,
    user: SignedInUser,
) -> Response:
    await HearingRtcService(services).update(token, user, peer_id, body)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{token}/rtc/peers/{peer_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Leave live audio/video")
async def leave_rtc(
    token: JoinToken,
    peer_id: Annotated[str, Path(pattern=config.RTC_PEER_ID_PATTERN)],
    services: AppServices,
    user: SignedInUser,
) -> Response:
    await HearingRtcService(services).leave(token, user, peer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{token}/rtc/signal",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Pass a connection message (offer, answer or network candidate) to another page",
)
async def signal_rtc(token: JoinToken, body: RtcSignal, services: AppServices, user: SignedInUser) -> Response:
    await HearingRtcService(services).signal(token, user, body)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{token}/photos/{lawyer_id}",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}},
    summary="An advocate's photo, for the AI advocate's picture while it speaks",
)
async def get_advocate_photo(token: JoinToken, lawyer_id: str, services: AppServices, user: SignedInUser) -> Response:
    data, content_type = await CourtRoomService(services).advocate_photo(token, user, lawyer_id)
    return Response(data, media_type=content_type, headers={"Cache-Control": "private, no-store"})


@router.get(
    "/{token}/judge-photos/{judge_id}",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}},
    summary="A judge's photo (Master -> Judges), shown beside their name in the hearing",
)
async def get_judge_photo(token: JoinToken, judge_id: str, services: AppServices, user: SignedInUser) -> Response:
    data, content_type = await CourtRoomService(services).judge_photo(token, user, judge_id)
    return Response(data, media_type=content_type, headers={"Cache-Control": "private, no-store"})


@router.get("/{token}/brief", response_model=AiBriefRead, summary="Your points for the AI advocate (private)")
async def get_ai_brief(token: JoinToken, services: AppServices, user: SignedInUser) -> AiBriefRead:
    return await CourtRoomService(services).get_brief(token, user)


@router.put("/{token}/brief", response_model=AiBriefRead, summary="Save your points for the AI advocate")
async def save_ai_brief(
    token: JoinToken, body: AiBriefUpdate, services: AppServices, user: SignedInUser
) -> AiBriefRead:
    """The AI uses the latest the next time it argues or answers the bench for you."""
    return await CourtRoomService(services).save_brief(token, user, body)


@router.get("/{token}/human-points", response_model=HumanPointsRead, summary="Your own points (private)")
async def get_human_points(token: JoinToken, services: AppServices, user: SignedInUser) -> HumanPointsRead:
    return await HumanPointsService(services).get(token, user)


@router.put("/{token}/human-points", response_model=HumanPointsRead, summary="Save your own points")
async def save_human_points(
    token: JoinToken, body: HumanPointsUpdate, services: AppServices, user: SignedInUser
) -> HumanPointsRead:
    return await HumanPointsService(services).save(token, user, body)


@router.post(
    "/{token}/human-points/review",
    response_model=HumanPointsRead,
    summary="The AI reviews your latest argument and adds to your points",
)
async def review_human_points(
    token: JoinToken, body: HumanPointsReview, services: AppServices, user: SignedInUser
) -> HumanPointsRead:
    join_rate_limiter.check(user.id)
    return await HumanPointsService(services).review(token, user, body)


@router.get(
    "/{token}/human-points/review/prompt",
    response_model=TurnPromptRead,
    summary="The prompt of the AI's last review of your points (yours alone)",
)
async def get_human_points_review_prompt(token: JoinToken, services: AppServices, user: SignedInUser) -> TurnPromptRead:
    return TurnPromptRead.model_validate(await HumanPointsService(services).review_material(token, user, "prompt"))


@router.get(
    "/{token}/human-points/review/passages",
    response_model=TurnPassagesRead,
    summary="The passages the AI's last review of your points searched out (yours alone)",
)
async def get_human_points_review_passages(
    token: JoinToken, services: AppServices, user: SignedInUser
) -> TurnPassagesRead:
    return TurnPassagesRead.model_validate(await HumanPointsService(services).review_material(token, user, "passages"))
