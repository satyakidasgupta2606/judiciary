from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Query, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app import config
from app.core.errors import AppError
from app.deps import ActiveCase, AppServices, CurrentUser, RequireLlmQuota
from app.schemas.common import Page
from app.schemas.documents import (
    ChunkingCreate,
    DocumentEmbeddingsRead,
    DocumentRead,
    DocumentUploadRead,
    EmbeddingJobCreate,
    FolderCreate,
    FolderRead,
    TranscriptCreate,
    TranscriptionRead,
)
from app.schemas.jobs import JobRead
from app.services.documents import DocumentService, get_upload_size
from app.services.transcription import get_base_content_type

from ._util import IdempotencyKey, build_streaming_file_response, to_job_read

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
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload a PDF; it is embedded in a background job",
)
async def upload_document(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    category: Annotated[str, Form(min_length=1, max_length=config.CATEGORY_MAX_CHARS)],
    file: Annotated[UploadFile, File()],
    chunk_size_chars: Annotated[int | None, Form()] = None,
    chunk_overlap_chars: Annotated[int | None, Form()] = None,
    idempotency_key: IdempotencyKey = None,
) -> DocumentUploadRead:
    chunking = read_chunking_form(chunk_size_chars, chunk_overlap_chars)
    document, job = await DocumentService(services, case, user).upload_document(
        category, file, chunking, idempotency_key
    )
    return DocumentUploadRead(document=document, job=to_job_read(job))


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
    case: ActiveCase,  # noqa: ARG001 -- transcription is scoped to a case the user can open
    services: AppServices,
    user: CurrentUser,  # noqa: ARG001
    audio: Annotated[UploadFile, File()],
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
    text = await services.transcriber(data, audio.filename or "recording", content_type)
    return TranscriptionRead(text=text)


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
