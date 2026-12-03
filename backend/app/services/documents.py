"""Case folders, documents, court proceedings, transcripts and Embed / Manage.

Files live on the local disk under DOCUMENTS_ROOT, in the case's folders
(<court>/<case-id>/documents/<folder>/), with the user's filenames, so files can
also be copied in by hand. The folder on disk is the truth for which documents
exist; Firestore (`documents`) keeps what is known about each one (embedding
status, hearing date, ...). A file with no record shows as pending until it is
embedded. Uploads return at once and are embedded in a background job.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

from fastapi import UploadFile

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.paths import (
    build_document_id,
    build_document_path,
    build_documents_folder,
    build_folder_label,
    build_slug,
    sanitize_filename,
)
from app.infra.container import Services
from app.jobs.runner import JobCancelledError, JobContext, build_job_id
from app.llm.errors import describe_embedding_error
from app.rag.text import extract_text, split_text
from app.rag.vector_store import is_same_model
from app.repositories.base import get_utc_now
from app.repositories.documents import DocumentRepository
from app.schemas.documents import (
    ChunkingCreate,
    DocumentEmbeddingRead,
    DocumentEmbeddingsRead,
    DocumentRead,
    FolderRead,
)
from app.services.billing import BillingService
from app.services.proceeding_parser import parse_court_proceeding

logger = logging.getLogger(__name__)


def to_document_read(
    record: dict[str, Any], *, current_model: str | None = None, index_model: str | None = None
) -> DocumentRead:
    """`current_model`: the enabled Embed model. A document embedded with another model is
    'outdated'. Records from before the model was stored use their folder index's model."""
    status = record.get("embedding_status", "pending")
    embedded_with = record.get("embedding_model") or index_model
    if status == "embedded" and current_model and not is_same_model(embedded_with, current_model):
        status = "outdated"
    return DocumentRead(
        id=record["id"],
        category=record["category"],
        filename=record["filename"],
        uploaded_at=record.get("uploaded_at"),
        embedding_status=status,
        chunk_count=record.get("chunk_count"),
        embedding_error=record.get("embedding_error"),
        source=record.get("source"),
        header=record.get("header"),
        judges=list(record.get("judges") or []),
        hearing_date=record.get("hearing_date"),
    )


def get_extension(filename: str) -> str:
    return "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def validate_filename(filename: str) -> str:
    """A filename from a URL must name one file directly in a folder."""
    if (
        not filename
        or "/" in filename
        or "\\" in filename
        or filename.startswith(".")
        or len(filename) > config.REQUESTED_FILENAME_MAX_CHARS
    ):
        raise AppError(404, "document_not_found", "Document not found.")
    return filename


def to_folder_read(name: str, label: str | None = None) -> FolderRead:
    return FolderRead(
        name=name,
        label=config.FOLDER_LABELS.get(name) or label or build_folder_label(name),
        is_built_in=name in config.BUILT_IN_FOLDERS,
    )


def _to_iso(mtime_ns: int) -> str:
    moment = datetime.fromtimestamp(mtime_ns / 1e9, tz=UTC)
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def get_upload_size(file: UploadFile) -> int:
    """Size of a spooled upload without reading it into memory."""
    if file.size is not None:  # set by Starlette while parsing the multipart body
        return file.size

    def _measure() -> int:
        file.file.seek(0, 2)
        size = file.file.tell()
        file.file.seek(0)
        return size

    return await asyncio.to_thread(_measure)


def _error_message(error: Exception, fallback: str) -> str:
    if isinstance(error, AppError):
        return str(error.detail.get("message", fallback)) if isinstance(error.detail, dict) else fallback
    return describe_embedding_error(error)


class DocumentService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.case = case
        self.user = user
        self.repo = DocumentRepository(services.db)
        self.blob_store = services.blob_store

    def _path(self, folder: str, filename: str) -> str:
        return build_document_path(self.case.prefix, folder, filename)

    # ---- folders ----------------------------------------------------------------

    async def list_folder_names(self) -> list[str]:
        """Built-in folders first (always present), then the case's own, by name."""
        documents = f"{self.case.prefix}/documents"
        for folder in config.BUILT_IN_FOLDERS:
            await self.blob_store.make_folder(build_documents_folder(self.case.prefix, folder))
        custom = [name for name in await self.blob_store.list_folders(documents) if name not in config.BUILT_IN_FOLDERS]
        return [*config.BUILT_IN_FOLDERS, *custom]

    async def list_folders(self) -> list[FolderRead]:
        folders = []
        for name in await self.list_folder_names():
            label = None
            if name not in config.BUILT_IN_FOLDERS:
                saved = await self.blob_store.get(
                    f"{build_documents_folder(self.case.prefix, name)}/{config.FOLDER_LABEL_FILE}"
                )
                label = saved.decode("utf-8", "replace").strip()[: config.FOLDER_LABEL_MAX_CHARS] if saved else None
            folders.append(to_folder_read(name, label))
        return folders

    async def create_folder(self, raw_name: str) -> FolderRead:
        name = build_slug(raw_name)
        if not name:
            raise AppError(422, "invalid_folder_name", "The folder name needs at least one letter or digit.")
        if len(name) > config.FOLDER_NAME_MAX_CHARS:
            raise AppError(
                422, "invalid_folder_name", f"Folder names can be up to {config.FOLDER_NAME_MAX_CHARS} characters."
            )
        if name in await self.list_folder_names():
            raise AppError(409, "folder_exists", f"This case already has a folder named '{name}'.")
        folder_path = build_documents_folder(self.case.prefix, name)
        await self.blob_store.make_folder(folder_path)
        # Keep the name as typed ('ECI', not 'Eci') for display; a folder made by hand gets a label from its name.
        label = " ".join(raw_name.split())[: config.FOLDER_LABEL_MAX_CHARS]
        await self.blob_store.put(f"{folder_path}/{config.FOLDER_LABEL_FILE}", label.encode("utf-8"), "text/plain")
        return to_folder_read(name, label)

    async def validate_folder(self, folder: str) -> str:
        if folder not in await self.list_folder_names():
            raise AppError(422, "unknown_category", f"This case has no folder named '{folder}'.")
        return folder

    # ---- listing / download ---------------------------------------------------

    async def list_documents(self, folder: str) -> list[DocumentRead]:
        """PDFs and transcripts in a folder, merged with what Firestore knows about them."""
        await self.validate_folder(folder)
        records = {record["filename"]: record for record in await self.repo.list_for_case(self.case.id, folder)}
        current_model = await self.services.embedders.get_model_name()
        index_model = (await self.services.vector_store.load(self.case.prefix, folder)).embedding_model
        documents = []
        folder_path = build_documents_folder(self.case.prefix, folder) + "/"
        for blob in await self.blob_store.list_blobs(folder_path):
            filename = blob.name[len(folder_path) :]
            if "/" in filename or get_extension(filename) not in config.CONTENT_TYPES:
                continue  # sub-folders and other file types are not documents
            record = records.get(filename) or {
                "id": build_document_id(self.case.id, folder, filename),
                "category": folder,
                "filename": filename,
                "embedding_status": "pending",
                "source": "copied",
            }
            documents.append(
                to_document_read(
                    {"uploaded_at": _to_iso(blob.generation), **record},
                    current_model=current_model,
                    index_model=index_model,
                )
            )
        return documents

    async def list_filenames(self, folder: str) -> list[str]:
        return [document.filename for document in await self.list_documents(folder)]

    async def _require_file(self, folder: str, filename: str) -> str:
        await self.validate_folder(folder)
        validate_filename(filename)
        path = self._path(folder, filename)
        if await self.blob_store.get_generation(path) is None:
            raise AppError(404, "document_not_found", "Document not found.")
        return path

    async def open_document(self, folder: str, filename: str) -> tuple[AsyncIterator[bytes], str]:
        """Stream a stored document (never the whole file in memory)."""
        path = await self._require_file(folder, filename)
        media_type = config.CONTENT_TYPES.get(get_extension(filename), "application/octet-stream")
        return self.blob_store.stream(path), media_type

    async def read_document(self, folder: str, filename: str) -> bytes:
        path = await self._require_file(folder, filename)
        data = await self.blob_store.get(path)
        if data is None:
            raise AppError(404, "document_not_found", f"'{filename}' is no longer in its folder.")
        return data

    # ---- upload -----------------------------------------------------------------

    async def upload_document(
        self, folder: str, file: UploadFile, chunking: ChunkingCreate, idempotency_key: str | None
    ) -> tuple[DocumentRead, dict[str, Any]]:
        await self.validate_folder(folder)
        await BillingService(self.services, self.user.id).ensure_can_spend()  # it is embedded right away
        if file.content_type not in ("application/pdf", "application/x-pdf", "application/octet-stream", None):
            raise AppError(415, "unsupported_media_type", "Only PDF files are accepted.")
        filename = sanitize_filename(file.filename, allowed_extensions=(".pdf",))
        max_bytes = config.UPLOAD_MAX_BYTES
        if await get_upload_size(file) > max_bytes:
            raise AppError(413, "payload_too_large", f"File is larger than {max_bytes // (1024 * 1024)} MB.")
        header = await file.read(len(config.PDF_MAGIC_BYTES))
        if header != config.PDF_MAGIC_BYTES:
            raise AppError(415, "not_a_pdf", "This file is not a valid PDF.")
        # Copied from the spooled upload, not read into memory; same name replaces the file.
        await self.blob_store.put_file(self._path(folder, filename), file.file, config.CONTENT_TYPES[".pdf"])
        return await self._record_and_embed(folder, filename, "upload", chunking, idempotency_key)

    async def create_transcript(
        self, label: str, text: str, chunking: ChunkingCreate, idempotency_key: str | None
    ) -> tuple[DocumentRead, dict[str, Any]]:
        await BillingService(self.services, self.user.id).ensure_can_spend()
        filename = sanitize_filename(f"{label}.txt", allowed_extensions=(".txt",))
        path = self._path(config.COURT_PROCEEDINGS_CATEGORY, filename)
        await self.blob_store.put(path, text.encode("utf-8"), config.CONTENT_TYPES[".txt"])
        return await self._record_and_embed(
            config.COURT_PROCEEDINGS_CATEGORY, filename, "audio_transcription", chunking, idempotency_key
        )

    async def _record_and_embed(
        self, folder: str, filename: str, source: str, chunking: ChunkingCreate, idempotency_key: str | None
    ) -> tuple[DocumentRead, dict[str, Any]]:
        document_id = build_document_id(self.case.id, folder, filename)
        await self.repo.save(
            document_id,
            {
                "case_id": self.case.id,
                "category": folder,
                "filename": filename,
                "uploaded_at": get_utc_now(),
                "uploaded_by": self.user.id,
                "source": source,
                "embedding_status": "queued",
                "embedding_error": None,
                "chunk_count": None,
            },
        )
        job = await self.services.job_runner.submit(
            job_id=build_job_id(self.user.id, idempotency_key),
            user_id=self.user.id,
            case_id=self.case.id,
            job_type="embed_document",
            params={"category": folder, "filename": filename, **chunking.model_dump()},
            work=lambda context: self._run_embed_job(context, folder, filename, chunking),
        )
        saved = await self.repo.get(document_id)
        return to_document_read(saved or {"id": document_id}), job

    # ---- embedding ------------------------------------------------------------------

    async def embed_document(self, folder: str, filename: str, chunking: ChunkingCreate) -> int:
        """Extract, chunk (with the user's chunking settings), embed and upsert one stored
        document; update its record (creating it for a file that was copied in by hand)."""
        document_id = build_document_id(self.case.id, folder, filename)
        await self.repo.update(
            document_id,
            {
                "case_id": self.case.id,
                "category": folder,
                "filename": filename,
                "embedding_status": "embedding",
                "embedding_error": None,
            },
        )
        try:
            data = await self.read_document(folder, filename)
            text = await self.services.run_cpu_bound(extract_text, filename, data)
            chunks = split_text(
                text, chunk_size_chars=chunking.chunk_size_chars, chunk_overlap_chars=chunking.chunk_overlap_chars
            )
            # The enabled Embed model (503 no_embed_model if none); recorded with the document.
            embedding_model = (await self.services.embedders.get()).model_name
            async with self.services.vector_store.get_lock(self.case.prefix, folder):
                started = time.monotonic()
                chunk_count = await self.services.vector_store.upsert_document(
                    self.case.prefix, folder, document_id=document_id, filename=filename, chunks=chunks
                )
                seconds = time.monotonic() - started
            await BillingService(self.services, self.user.id).charge_embedding(
                chunks, kind="document_embedding", duration_seconds=seconds
            )
        except Exception as error:
            message = _error_message(error, "Embedding failed.")
            await self.repo.update(document_id, {"embedding_status": "failed", "embedding_error": message})
            raise

        fields: dict[str, Any] = {
            "embedding_status": "embedded",
            "embedding_model": embedding_model,
            "chunk_count": chunk_count,
            "chunk_size_chars": chunking.chunk_size_chars,
            "chunk_overlap_chars": chunking.chunk_overlap_chars,
            "embedding_error": None if chunk_count else config.NO_TEXT_MESSAGE,
            "embedded_at": get_utc_now(),
        }
        if folder == config.COURT_PROCEEDINGS_CATEGORY:
            parsed = parse_court_proceeding(text)
            fields.update(header=parsed["header"], judges=parsed["judges"], hearing_date=parsed["hearing_date"])
        await self.repo.update(document_id, fields)
        return chunk_count

    async def start_document_embedding(
        self, folder: str, filename: str, chunking: ChunkingCreate, idempotency_key: str | None
    ) -> dict[str, Any]:
        """Embed (or re-embed) one stored document in a background job: the embed button
        on a document row. Its old chunks in the folder's index are replaced."""
        await self._require_file(folder, filename)
        document_id = build_document_id(self.case.id, folder, filename)
        record = await self.repo.get(document_id) or {}
        if record.get("embedding_status") in ("queued", "embedding"):
            raise AppError(409, "already_embedding", f"'{filename}' is already being embedded.")
        await BillingService(self.services, self.user.id).ensure_can_spend()
        await self.repo.update(
            document_id,
            {
                "case_id": self.case.id,
                "category": folder,
                "filename": filename,
                "embedding_status": "queued",
                "embedding_error": None,
            },
        )
        return await self.services.job_runner.submit(
            job_id=build_job_id(self.user.id, idempotency_key),
            user_id=self.user.id,
            case_id=self.case.id,
            job_type="embed_document",
            params={"category": folder, "filename": filename, **chunking.model_dump()},
            work=lambda context: self._run_embed_job(context, folder, filename, chunking),
        )

    async def _run_embed_job(
        self, job: JobContext, folder: str, filename: str, chunking: ChunkingCreate
    ) -> dict[str, Any]:
        await job.report_progress(0, 1, f"Embedding {filename}")
        chunk_count = await self.embed_document(folder, filename, chunking)
        await job.report_progress(1, 1, "Done")
        return {"category": folder, "filename": filename, "chunk_count": chunk_count}

    # ---- delete -------------------------------------------------------------------

    async def delete_document(self, folder: str, filename: str) -> None:
        """Delete a document everywhere: index entries, Firestore record, the file."""
        path = await self._require_file(folder, filename)
        async with self.services.vector_store.get_lock(self.case.prefix, folder):
            await self.services.vector_store.delete_document(self.case.prefix, folder, filename)
        await self.repo.delete(build_document_id(self.case.id, folder, filename))
        await self.blob_store.delete(path)

    # ---- Embed / Manage -----------------------------------------------------------

    async def list_embeddings(self) -> DocumentEmbeddingsRead:
        items: list[DocumentEmbeddingRead] = []
        current_model = await self.services.embedders.get_model_name()
        for category in await self.list_folder_names():
            index = await self.services.vector_store.load(self.case.prefix, category)
            # Embedded with another model counts as not embedded: "Embed pending" redoes them.
            is_current = current_model is None or is_same_model(index.embedding_model, current_model)
            embedded = index.documents if is_current else {}
            for filename in await self.list_filenames(category):
                entry = embedded.get(filename)
                items.append(
                    DocumentEmbeddingRead(
                        category=category,
                        filename=filename,
                        status="embedded" if entry else "pending",
                        chunk_count=entry.chunk_count if entry else 0,
                        embedded_at=entry.embedded_at if entry else None,
                    )
                )
        embedded_count = sum(item.status == "embedded" for item in items)
        return DocumentEmbeddingsRead(
            items=items,
            total_count=len(items),
            embedded_count=embedded_count,
            pending_count=len(items) - embedded_count,
        )

    async def start_embedding_job(
        self, mode: str, is_confirmed: bool, chunking: ChunkingCreate, idempotency_key: str | None
    ) -> dict[str, Any]:
        if mode == "all" and not is_confirmed:
            raise AppError(
                422, "confirmation_required", "Confirm that every category's index will be cleared and rebuilt."
            )
        await BillingService(self.services, self.user.id).ensure_can_spend()
        return await self.services.job_runner.submit(
            job_id=build_job_id(self.user.id, idempotency_key),
            user_id=self.user.id,
            case_id=self.case.id,
            job_type="reembed_all" if mode == "all" else "embed_pending",
            params={"mode": mode, **chunking.model_dump()},
            work=lambda job: self._run_embedding_job(job, chunking, should_rebuild=mode == "all"),
        )

    async def _run_embedding_job(
        self, job: JobContext, chunking: ChunkingCreate, *, should_rebuild: bool
    ) -> dict[str, Any]:
        if should_rebuild:
            # Every stored document (PDFs and transcripts) is re-embedded below, so
            # nothing is silently dropped from the rebuilt indexes.
            for category in await self.list_folder_names():
                async with self.services.vector_store.get_lock(self.case.prefix, category):
                    await self.services.vector_store.clear_index(self.case.prefix, category)
        embeddings = await self.list_embeddings()
        todo = embeddings.items if should_rebuild else [item for item in embeddings.items if item.status == "pending"]
        embedded_count, failures = 0, []
        for index, item in enumerate(todo):
            try:
                await job.report_progress(index, len(todo), f"Embedding {item.filename} ({index + 1}/{len(todo)})")
            except JobCancelledError:
                if should_rebuild:
                    job.warnings.append(
                        "Stopped part-way: documents not re-embedded yet show as Pending. "
                        "Use 'Embed pending documents' to finish."
                    )
                raise
            try:
                await self.embed_document(item.category, item.filename, chunking)
                embedded_count += 1
            except Exception as error:  # keep going; report per-document failures
                logger.warning(
                    "Embedding failed", extra={"fields": {"category": item.category, "filename": item.filename}}
                )
                failures.append(
                    {
                        "category": item.category,
                        "filename": item.filename,
                        "message": _error_message(error, "Embedding failed."),
                    }
                )
        await job.report_progress(len(todo), len(todo), "Done")
        return {"embedded_count": embedded_count, "failures": failures, "total_count": len(todo)}
