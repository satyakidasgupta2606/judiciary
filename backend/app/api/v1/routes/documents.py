from __future__ import annotations

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, File, Form, Query, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import Response, StreamingResponse
from pydantic import ValidationError

from app import config
from app.core.errors import AppError
from app.deps import ActiveCase, AppServices, CurrentUser, RequireLlmQuota
from app.schemas.common import Page
from app.schemas.documents import (
    ChunkingCreate,
    CleaningCreate,
    DocumentEmbeddingsRead,
    DocumentRead,
    DocumentUploadRead,
    EmbeddingJobCreate,
    FiledByUpdate,
    FolderCreate,
    FolderRead,
    ProceedingPeopleUpdate,
    SummaryCreate,
    SummaryPromptRead,
    SummaryRead,
    SummarySave,
    TranscriptCreate,
    TranscriptionRead,
)
from app.schemas.jobs import JobRead
from app.services.documents import DocumentService, get_upload_size
from app.services.summary import SummaryService
from app.services.transcription import get_base_content_type, transcribe_recording

from ._util import IdempotencyKey, build_file_response, build_streaming_file_response, to_job_read

router = APIRouter(prefix="/cases/{case_id}", tags=["documents"])


@router.get("/folders", response_model=list[FolderRead], summary="The case's folders: built-in first, then its own")
async def list_folders(case: ActiveCase, services: AppServices, user: CurrentUser) -> list[FolderRead]:
    return await DocumentService(services, case, user).list_folders()


@router.post(
    "/folders", response_model=FolderRead, status_code=status.HTTP_201_CREATED, summary="Create a folder in this case"
)
async def create_folder(body: FolderCreate, case: ActiveCase, services: AppServices, user: CurrentUser) -> FolderRead:
    return await DocumentService(services, case, user).create_folder(body.name)


@router.get("/documents", response_model=Page[DocumentRead], summary="Documents of one category in this case")
async def list_documents(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: Annotated[str, Query(min_length=1, max_length=config.CATEGORY_MAX_CHARS)],
) -> Page[DocumentRead]:
    items = await DocumentService(services, case, user).list_documents(category)
    return Page[DocumentRead](items=items)  # small per-case lists, capped server-side


def read_chunking_form(size: int | None, overlap: int | None) -> ChunkingCreate:
    """Chunking settings sent as upload form fields; missing ones take the defaults."""
    values = {"chunk_size_chars": size, "chunk_overlap_chars": overlap}
    try:
        return ChunkingCreate.model_validate({key: value for key, value in values.items() if value is not None})
    except ValidationError as error:
        raise RequestValidationError(error.errors()) from error


@router.post(
    "/documents",
    response_model=DocumentUploadRead,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a PDF. Nothing else happens: clean it (scanner icon), then embed it",
)
async def upload_document(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: Annotated[str, Form(min_length=1, max_length=config.CATEGORY_MAX_CHARS)],
    file: Annotated[UploadFile, File()],
    filed_by_side: Annotated[str | None, Form(max_length=config.CATEGORY_MAX_CHARS)] = None,
    filed_by: Annotated[
        str | None, Form(max_length=config.CASE_PARTY_TEXT_MAX_CHARS, description="Names, one per line")
    ] = None,
    judges: Annotated[str | None, Form(max_length=config.CASE_PARTY_TEXT_MAX_CHARS, description="One per line")] = None,
    petitioner_advocates: Annotated[str | None, Form(max_length=config.CASE_PARTY_TEXT_MAX_CHARS)] = None,
    respondent_advocates: Annotated[str | None, Form(max_length=config.CASE_PARTY_TEXT_MAX_CHARS)] = None,
    hearing_date: Annotated[dt.date | None, Form(description="Court proceedings: YYYY-MM-DD")] = None,
) -> DocumentUploadRead:
    document, _ = await DocumentService(services, case, user).upload_document(
        category,
        file,
        filed_by_side=filed_by_side or None,
        filed_by=(filed_by or "").split("\n"),
        judges=(judges or "").split("\n"),
        petitioner_advocates=(petitioner_advocates or "").split("\n"),
        respondent_advocates=(respondent_advocates or "").split("\n"),
        hearing_date=hearing_date,
    )
    return DocumentUploadRead(document=document, job=None)


@router.get(
    "/documents/{category}/{filename}",
    response_class=StreamingResponse,
    summary="Download a stored document (streamed)",
)
async def download_document(
    case: ActiveCase, services: AppServices, user: CurrentUser, category: str, filename: str
) -> StreamingResponse:
    stream, media_type = await DocumentService(services, case, user).open_document(category, filename)
    return build_streaming_file_response(stream, filename, media_type)


@router.post(
    "/documents/{category}/{filename}/cleaning",
    response_model=JobRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Check a PDF for pages that need cleaning and clean them (scanner icon), in a background job",
)
async def clean_document(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: str,
    filename: str,
    body: CleaningCreate,
    idempotency_key: IdempotencyKey = None,
) -> JobRead:
    job = await DocumentService(services, case, user).start_cleaning(category, filename, body, idempotency_key)
    return to_job_read(job)


@router.get(
    "/documents/{category}/{filename}/cleaned",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
    summary="Download the cleaned copy: the PDF with only its cleaned pages replaced",
)
async def download_cleaned_document(
    case: ActiveCase, services: AppServices, user: CurrentUser, category: str, filename: str
) -> Response:
    data = await DocumentService(services, case, user).open_cleaned_pdf(category, filename)
    name = f"{filename.removesuffix('.pdf').removesuffix('.PDF')} - cleaned.pdf"
    return build_file_response(data, name, "application/pdf")


@router.post(
    "/documents/{category}/{filename}/embedding",
    response_model=JobRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Embed (or re-embed) one document in a background job",
)
async def embed_document(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: str,
    filename: str,
    body: ChunkingCreate | None = None,
    idempotency_key: IdempotencyKey = None,
) -> JobRead:
    job = await DocumentService(services, case, user).start_document_embedding(
        category, filename, body or ChunkingCreate(), idempotency_key
    )
    return to_job_read(job)


@router.put(
    "/documents/court-proceedings/{filename}/people",
    response_model=DocumentRead,
    summary="Change the judges and each side's advocates on a court proceeding",
)
async def update_proceeding_people(
    case: ActiveCase, services: AppServices, user: CurrentUser, filename: str, body: ProceedingPeopleUpdate
) -> DocumentRead:
    return await DocumentService(services, case, user).update_proceeding_people(
        filename, body.judges, body.petitioner_advocates, body.respondent_advocates, body.hearing_date
    )


@router.put(
    "/documents/{category}/{filename}/filed-by",
    response_model=DocumentRead,
    summary="Change who filed a writ petition or affidavit (one side's parties; empty clears it)",
)
async def update_filed_by(
    case: ActiveCase, services: AppServices, user: CurrentUser, category: str, filename: str, body: FiledByUpdate
) -> DocumentRead:
    return await DocumentService(services, case, user).update_filed_by(
        category, filename, body.filed_by_side, body.filed_by
    )


@router.post(
    "/documents/{category}/{filename}/summary",
    response_model=SummaryRead,
    summary="Summarise one document (raw text; up to the Max Token asked for). Not saved.",
    dependencies=[RequireLlmQuota],
)
async def summarize_document(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: str,
    filename: str,
    body: SummaryCreate,
) -> SummaryRead:
    return await SummaryService(services, case, user).summarize(category, filename, body)


@router.get(
    "/documents/{category}/{filename}/prompt",
    response_model=SummaryPromptRead,
    summary="The prompt a saved summary was written with (each model call, in order)",
)
async def get_summary_prompt(
    case: ActiveCase, services: AppServices, user: CurrentUser, category: str, filename: str
) -> SummaryPromptRead:
    return await DocumentService(services, case, user).get_summary_prompt(category, filename)


@router.post(
    "/documents/{category}/{filename}/summary/save",
    response_model=DocumentUploadRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Save a summary as '<document> - Summary.txt' under the document, and embed it",
)
async def save_summary(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: str,
    filename: str,
    body: SummarySave,
    idempotency_key: IdempotencyKey = None,
) -> DocumentUploadRead:
    heading = f"Summary of {filename}" + (f" ({body.model_label})" if body.model_label else "")
    chunking = ChunkingCreate(chunk_size_chars=body.chunk_size_chars, chunk_overlap_chars=body.chunk_overlap_chars)
    document, job = await DocumentService(services, case, user).create_summary(
        category,
        filename,
        f"{heading}\n\n{body.summary.strip()}\n",
        chunking,
        idempotency_key,
        prompt=body.prompt,
        model_label=body.model_label,
        thinking_label=body.thinking_label,
    )
    return DocumentUploadRead(document=document, job=to_job_read(job))


@router.delete(
    "/documents/{category}/{filename}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a document everywhere"
)
async def delete_document(
    case: ActiveCase, services: AppServices, user: CurrentUser, category: str, filename: str
) -> None:
    await DocumentService(services, case, user).delete_document(category, filename)


@router.post(
    "/transcriptions",
    response_model=TranscriptionRead,
    dependencies=[RequireLlmQuota],
    summary="Transcribe a recorded hearing (not saved until it is saved as a transcript)",
)
async def create_transcription(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    audio: Annotated[UploadFile, File()],
    has_speakers: Annotated[
        bool, Form(description="Gemini 3.5 Transcribe only: label who spoke (Speaker 1, 2, ...)")
    ] = True,
) -> TranscriptionRead:
    content_type = get_base_content_type(audio.content_type)
    if content_type not in config.ALLOWED_AUDIO_TYPES:
        raise AppError(415, "unsupported_media_type", "Unsupported audio format.")
    max_bytes = config.AUDIO_MAX_BYTES
    if await get_upload_size(audio) > max_bytes:
        raise AppError(413, "payload_too_large", f"Recording is larger than {max_bytes // (1024 * 1024)} MB.")
    data = await audio.read()  # bounded above; sent on to the provider as-is
    if not data:
        raise AppError(422, "empty_audio", "The recording is empty.")
    filename = audio.filename or "recording"
    return await transcribe_recording(services, case, user, data, filename, content_type, has_speakers=has_speakers)


@router.post(
    "/transcripts",
    response_model=DocumentUploadRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Save a transcript as a court proceeding",
)
async def create_transcript(
    body: TranscriptCreate,
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    idempotency_key: IdempotencyKey = None,
) -> DocumentUploadRead:
    service = DocumentService(services, case, user)
    document, job = await service.create_transcript(body.label, body.text, body, idempotency_key)
    return DocumentUploadRead(document=document, job=to_job_read(job))


@router.get(
    "/document-embeddings",
    response_model=DocumentEmbeddingsRead,
    summary="Stored documents and whether each is embedded (Embed / Manage)",
)
async def list_document_embeddings(
    case: ActiveCase, services: AppServices, user: CurrentUser
) -> DocumentEmbeddingsRead:
    return await DocumentService(services, case, user).list_embeddings()


@router.post(
    "/embedding-jobs",
    response_model=JobRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Embed pending documents, or re-embed all",
)
async def create_embedding_job(
    body: EmbeddingJobCreate,
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    idempotency_key: IdempotencyKey = None,
) -> JobRead:
    service = DocumentService(services, case, user)
    job = await service.start_embedding_job(body.mode, body.is_confirmed, body, idempotency_key)
    return to_job_read(job)
