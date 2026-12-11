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
import datetime as dt
import json
import logging
import time
from collections.abc import AsyncIterator, Collection
from datetime import UTC, datetime
from typing import Any

from fastapi import UploadFile

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.hearing_dates import format_hearing_date, parse_hearing_date
from app.domain.parties import split_party_names
from app.domain.paths import (
    build_document_cleaned_path,
    build_document_id,
    build_document_pages_path,
    build_document_path,
    build_document_text_path,
    build_documents_folder,
    build_folder_label,
    build_slug,
    build_summary_prompt_path,
    sanitize_filename,
)
from app.infra.container import Services
from app.jobs.runner import JobCancelledError, JobContext, build_job_id
from app.llm.errors import describe_embedding_error
from app.llm.models import ModelSpec
from app.rag.cleaned_pdf import CleanedPage, build_cleaned_pdf, split_pages
from app.rag.pages import drop_page_numbers, extract_pdf_pages
from app.rag.text import extract_text, split_text
from app.rag.vector_store import is_same_model
from app.repositories.base import get_utc_now
from app.repositories.documents import DocumentRepository
from app.repositories.judges import JudgeRepository
from app.schemas.cases import to_case_lawyers
from app.schemas.documents import (
    ChunkingCreate,
    DocumentEmbeddingRead,
    DocumentEmbeddingsRead,
    DocumentRead,
    FolderRead,
    SummaryPromptCall,
    SummaryPromptRead,
)
from app.services.billing import BillingService
from app.services.models import ModelService
from app.services.page_reader import PageReader
from app.services.proceeding_parser import parse_court_proceeding

logger = logging.getLogger(__name__)


def to_document_read(
    record: dict[str, Any],
    *,
    current_model: str | None = None,
    index_model: str | None = None,
    indexed_filenames: Collection[str] | None = None,
) -> DocumentRead:
    """`current_model`: the enabled Embed model. A document embedded with another model is
    'outdated'. Records from before the model was stored use their folder index's model.

    `indexed_filenames`: the documents in the folder's index. One marked embedded but not in
    it is 'outdated' too: its vectors were dropped, e.g. when embedding another document with
    a new model started the folder's index afresh. Without this check such a record would
    borrow the new index's model and look embedded while Ask AI can't find it."""
    status = record.get("embedding_status", "pending")
    embedded_with = record.get("embedding_model") or index_model
    if status == "embedded" and current_model and not is_same_model(embedded_with, current_model):
        status = "outdated"
    if status == "embedded" and indexed_filenames is not None and record["filename"] not in indexed_filenames:
        status = "outdated"
    return DocumentRead(
        id=record["id"],
        category=record["category"],
        filename=record["filename"],
        uploaded_at=record.get("uploaded_at"),
        embedding_status=status,
        chunk_count=record.get("chunk_count"),
        char_count=record.get("char_count"),
        embedding_error=record.get("embedding_error"),
        source=record.get("source"),
        summary_of=record.get("summary_of"),
        has_prompt=bool(record.get("has_prompt")),
        summary_model_label=record.get("summary_model_label"),
        summary_thinking_label=record.get("summary_thinking_label"),
        petitioner_advocates=list(record.get("petitioner_advocates") or []),
        respondent_advocates=list(record.get("respondent_advocates") or []),
        filed_by_side=record.get("filed_by_side"),
        filed_by=list(record.get("filed_by") or []),
        embedded_chunk_count=record.get("embedded_chunk_count") if status == "embedding" else None,
        read_page_done=record.get("read_page_done") if status == "embedding" else None,
        read_page_total=record.get("read_page_total") if status == "embedding" else None,
        page_count=record.get("page_count"),
        pages_read_count=int(record.get("pages_read_count") or 0),
        pages_unread_count=int(record.get("pages_unread_count") or 0),
        read_model_label=record.get("read_model_label"),
        pages_failed=list(record.get("pages_failed") or []),
        pages_failed_reason=record.get("pages_failed_reason"),
        total_chunk_count=record.get("total_chunk_count") if status == "embedding" else None,
        header=record.get("header"),
        judges=list(record.get("judges") or []),
        hearing_date=record.get("hearing_date"),
        hearing_date_iso=record.get("hearing_date_iso") or parse_hearing_date(record.get("hearing_date")),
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

    def _text_path(self, folder: str, filename: str) -> str:
        return build_document_text_path(self.case.prefix, folder, filename)

    async def get_text(self, folder: str, filename: str) -> str:
        """The document's text as everything uses it (embedding, summaries, Ask AI, analysis):
        with its image pages read when they were (Read Pages), else its text layer."""
        stored = await self.blob_store.get(self._text_path(folder, filename))
        if stored is not None:
            return stored.decode("utf-8")
        data = await self.read_document(folder, filename)
        return str(await self.services.run_cpu_bound(extract_text, filename, data))

    async def _prepare_text(
        self, folder: str, filename: str, document_id: str, read_model_id: str | None
    ) -> tuple[str, dict[str, Any]]:
        """The text to embed (the cleaned text). A PDF's image, handwritten and garbled pages are
        read by the Read Pages model chosen in Chunking settings the first time and kept; pages
        it couldn't read are tried again on the next embedding (the others aren't read or charged
        twice). Choosing another model reads the pages afresh; choosing none embeds the text
        layer. The record notes what was read, failed or unread."""
        spec = await ModelService(self.services).get_read_pages_spec(read_model_id)
        pages_path = build_document_pages_path(self.case.prefix, folder, filename)
        text_path = self._text_path(folder, filename)
        stored = await self.blob_store.get(text_path)
        saved_pages = await self.blob_store.get(pages_path)
        progress = json.loads(saved_pages) if saved_pages else {}
        # Pages read by another model don't count for this one (older saves name no model).
        is_same_reader = spec is not None and progress.get("model_id", spec.id) == spec.id
        if not is_same_reader:
            progress = {}
        if stored is not None and is_same_reader and not progress.get("failed"):
            return stored.decode("utf-8"), {}  # every page read: nothing to read again
        data = await self.read_document(folder, filename)
        if not filename.lower().endswith(".pdf"):
            return str(await self.services.run_cpu_bound(extract_text, filename, data)), {}
        if stored is not None:  # read by another model, or now by none: the cleaned text changes
            await self.blob_store.delete(text_path)
        await self.blob_store.delete(self._cleaned_path(folder, filename))

        async def save_read_progress(done: int, total: int) -> None:
            await self.repo.update(document_id, {"read_page_done": done, "read_page_total": total})

        # Pages read before (also by a run that was interrupted) aren't read or charged again.
        already_read = {int(index): text for index, text in (progress.get("read") or {}).items()}

        async def save_pages(read: dict[int, str], failed: dict[int, str]) -> None:
            await self._save_pages(pages_path, spec, read, failed)

        result = await PageReader(self.services, self.user.id).read_pdf(
            filename, data, save_read_progress, already_read, save_pages, spec
        )
        if result.read_count or result.failed:
            await self.blob_store.put(text_path, result.text.encode("utf-8"), config.CONTENT_TYPES[".txt"])
            await self._save_pages(pages_path, spec, result.read, result.failed)
        failed_pages = sorted(index + 1 for index in result.failed)
        return result.text, {
            "page_count": result.page_count,
            "pages_read_count": result.read_count,
            "pages_unread_count": result.unread_count,
            "pages_failed": failed_pages,
            "pages_failed_reason": next(iter(result.failed.values()), None),
            "read_model_label": result.model_label,
            "read_model_id": spec.id if spec and result.model_label else None,
            "read_page_done": None,
            "read_page_total": None,
        }

    async def _save_pages(
        self, pages_path: str, spec: ModelSpec | None, read: dict[int, str], failed: dict[int, str]
    ) -> None:
        pages = {
            "model_id": spec.id if spec else None,
            "read": {str(index): text for index, text in read.items()},
            "failed": {str(index): reason for index, reason in failed.items()},
        }
        await self.blob_store.put(pages_path, json.dumps(pages).encode("utf-8"), "application/json")

    def _cleaned_path(self, folder: str, filename: str) -> str:
        return build_document_cleaned_path(self.case.prefix, folder, filename)

    async def open_cleaned_pdf(self, folder: str, filename: str) -> bytes:
        """The cleaned PDF: the text that is embedded and summarized, one original page per page,
        each marked with whether the Read Pages model wrote it out from its image. Built when
        first downloaded and kept until the text changes (an Embed with another model)."""
        await self._require_file(folder, filename)
        if not filename.lower().endswith(".pdf"):
            raise AppError(422, "not_a_pdf", "Only uploaded PDFs have a cleaned copy; this is already text.")
        cleaned_path = self._cleaned_path(folder, filename)
        cached = await self.blob_store.get(cleaned_path)
        if cached is not None:
            return cached
        data = await self.read_document(folder, filename)
        stored = await self.blob_store.get(self._text_path(folder, filename))
        saved_pages = await self.blob_store.get(build_document_pages_path(self.case.prefix, folder, filename))
        progress = json.loads(saved_pages) if saved_pages and stored is not None else {}
        record = await self.repo.get(build_document_id(self.case.id, folder, filename)) or {}
        own_pages = await self.services.run_cpu_bound(extract_pdf_pages, data)
        texts = split_pages(stored.decode("utf-8")) if stored is not None else {}
        read = {int(index) + 1 for index in (progress.get("read") or {})}
        failed = {int(index) + 1 for index in (progress.get("failed") or {})}
        label = record.get("read_model_label") or "the Read Pages model"
        pages = [
            CleanedPage(
                number=number,
                text=texts.get(number, "") if stored is not None else drop_page_numbers(own).strip(),
                read_by=label if number in read else None,
                is_failed=number in failed,
            )
            for number, own in enumerate(own_pages, 1)
        ]
        unread = 0 if read else int(record.get("pages_unread_count") or 0)
        built = bytes(await self.services.run_cpu_bound(build_cleaned_pdf, filename, pages, len(own_pages), unread))
        await self.blob_store.put(cleaned_path, built, config.CONTENT_TYPES[".pdf"])
        return built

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
        index = await self.services.vector_store.load(self.case.prefix, folder)
        listed: list[str] = []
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
            records[filename] = {"uploaded_at": _to_iso(blob.generation), **record}
            listed.append(filename)
        # Documents embedded before the count was kept (or copied in by hand): count once, then keep it.
        missing = [filename for filename in listed if records[filename].get("char_count") is None]
        counts = await asyncio.gather(*(self._count_characters(folder, filename) for filename in missing))
        for filename, count in zip(missing, counts, strict=True):
            if count is not None:
                record = records[filename]
                record["char_count"] = count
                # Only the count (a running embedding job owns the status), plus what a
                # hand-copied file's new record needs to be listed with the case's folder.
                fields: dict[str, Any] = {"case_id": self.case.id, "category": folder, "filename": filename}
                if record.get("source") == "copied":
                    fields.update(source="copied", embedding_status=record.get("embedding_status", "pending"))
                await self.repo.update(record["id"], {**fields, "char_count": count})
        return [
            to_document_read(
                records[filename],
                current_model=current_model,
                index_model=index.embedding_model,
                indexed_filenames=index.documents.keys(),
            )
            for filename in listed
        ]

    async def _count_characters(self, folder: str, filename: str) -> int | None:
        """Characters of extracted text, as chunked; None (and logged) if the file can't be read."""
        try:
            text = await self.get_text(folder, filename)
        except Exception:
            logger.warning("Couldn't count a document's characters", extra={"fields": {"filename": filename}})
            return None
        return len(text.strip())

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

    def check_filed_by(self, folder: str, side: str | None, names: list[str]) -> dict[str, Any]:
        """Who filed a writ petition or affidavit: one side, and only that side's parties."""
        names = [name.strip() for name in names if name.strip()]
        if side is None and not names:
            # A new upload replaces the file, so it also replaces who filed it.
            return {"filed_by_side": None, "filed_by": []} if folder in config.FILED_BY_CATEGORIES else {}
        if folder not in config.FILED_BY_CATEGORIES:
            raise AppError(422, "filed_by_not_allowed", "Only writ petitions and affidavits record who filed them.")
        if side not in config.FILED_BY_SIDES:
            raise AppError(422, "filed_by_side", "Choose the petitioner or the respondent side.")
        if not names:
            raise AppError(422, "filed_by_empty", f"Choose at least one {side}.")
        known = split_party_names(str(self.case.record.get(f"{side}s") or ""))
        unknown = [name for name in names if name not in known]
        if unknown:
            raise AppError(422, "filed_by_unknown", f"Not a {side} in this case: {', '.join(unknown)}.")
        return {"filed_by_side": side, "filed_by": list(dict.fromkeys(names))}

    async def check_proceeding_people(
        self,
        judges: list[str],
        petitioner_advocates: list[str],
        respondent_advocates: list[str],
        hearing_date: dt.date | None = None,
    ) -> dict[str, Any]:
        """Judges from the Judges master; advocates from the case's own, for that side; the
        hearing date as chosen (None: read from the document's text when it is embedded)."""

        def clean(names: list[str]) -> list[str]:
            return list(dict.fromkeys(name.strip() for name in names if name.strip()))

        chosen: dict[str, Any] = {
            "judges": clean(judges),
            "petitioner_advocates": clean(petitioner_advocates),
            "respondent_advocates": clean(respondent_advocates),
        }
        known_judges = {str(record.get("name", "")) for record in await JudgeRepository(self.services.db).list_all()}
        unknown = [name for name in chosen["judges"] if name not in known_judges]
        if unknown:
            raise AppError(422, "unknown_judge", f"Not in Master -> Judges: {', '.join(unknown)}.")
        for side in ("petitioner", "respondent"):
            lawyers = to_case_lawyers(self.case.record.get(f"{side}_lawyers")) or []
            known = {str(lawyer.get("name", "")) for lawyer in lawyers if isinstance(lawyer, dict)}
            unknown = [name for name in chosen[f"{side}_advocates"] if name not in known]
            if unknown:
                raise AppError(
                    422, "unknown_advocate", f"Not an advocate for the {side} in this case: {', '.join(unknown)}."
                )
        if hearing_date is not None:
            iso = hearing_date.isoformat()
            chosen |= {"hearing_date": format_hearing_date(iso), "hearing_date_iso": iso}
        else:
            chosen |= {"hearing_date_iso": None}
        return chosen

    async def update_proceeding_people(
        self,
        filename: str,
        judges: list[str],
        petitioner_advocates: list[str],
        respondent_advocates: list[str],
        hearing_date: dt.date | None = None,
    ) -> DocumentRead:
        """Change who was in a stored court proceeding (its record only: not re-embedded)."""
        folder = config.COURT_PROCEEDINGS_CATEGORY
        document_id = build_document_id(self.case.id, folder, filename)
        if await self.repo.get(document_id) is None:
            raise AppError(404, "document_not_found", f"'{filename}' isn't in Court Proceedings.")
        people = await self.check_proceeding_people(judges, petitioner_advocates, respondent_advocates, hearing_date)
        await self.repo.update(document_id, people)
        return to_document_read(await self.repo.get(document_id) or {"id": document_id})

    async def update_filed_by(self, folder: str, filename: str, side: str | None, names: list[str]) -> DocumentRead:
        """Change who filed a stored writ petition or affidavit (its record only: not re-embedded)."""
        await self.validate_folder(folder)
        if folder not in config.FILED_BY_CATEGORIES:
            raise AppError(422, "filed_by_not_allowed", "Only writ petitions and affidavits record who filed them.")
        document_id = build_document_id(self.case.id, folder, filename)
        if await self.repo.get(document_id) is None:
            raise AppError(404, "document_not_found", f"'{filename}' isn't in this folder.")
        await self.repo.update(document_id, self.check_filed_by(folder, side, names))
        return to_document_read(await self.repo.get(document_id) or {"id": document_id})

    async def upload_document(
        self,
        folder: str,
        file: UploadFile,
        chunking: ChunkingCreate,
        idempotency_key: str | None,
        *,
        filed_by_side: str | None = None,
        filed_by: list[str] | None = None,
        judges: list[str] | None = None,
        petitioner_advocates: list[str] | None = None,
        respondent_advocates: list[str] | None = None,
        hearing_date: dt.date | None = None,
    ) -> tuple[DocumentRead, dict[str, Any]]:
        await self.validate_folder(folder)
        filed = self.check_filed_by(folder, filed_by_side, filed_by or [])
        people = [
            name
            for names in (judges, petitioner_advocates, respondent_advocates)
            for name in names or []
            if name.strip()
        ]
        if folder == config.COURT_PROCEEDINGS_CATEGORY:
            # Chosen people replace the earlier ones (judges left empty stay empty).
            filed |= await self.check_proceeding_people(
                judges or [], petitioner_advocates or [], respondent_advocates or [], hearing_date
            )
            if hearing_date is None:
                filed["hearing_date"] = ""  # a new upload: read its date from its own text
        elif people or hearing_date is not None:
            raise AppError(
                422,
                "people_not_allowed",
                "Judges, advocates and the hearing date are recorded only on court proceedings.",
            )
        await BillingService(self.services, self.user.id).ensure_can_spend()  # it is embedded right away
        await ModelService(self.services).get_read_pages_spec(chunking.read_model_id)  # 422 if not one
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
        await self.blob_store.delete(self._text_path(folder, filename))  # a new file: its pages are read afresh
        await self.blob_store.delete(build_document_pages_path(self.case.prefix, folder, filename))
        await self.blob_store.delete(self._cleaned_path(folder, filename))
        return await self._record_and_embed(folder, filename, "upload", chunking, idempotency_key, extra=filed)

    async def create_transcript(
        self,
        label: str,
        text: str,
        chunking: ChunkingCreate,
        idempotency_key: str | None,
        *,
        source: str = "audio_transcription",
        details: dict[str, Any] | None = None,
    ) -> tuple[DocumentRead, dict[str, Any]]:
        """A text document in Court Proceedings. `details` (judges, hearing_date) are saved on
        its record as given, e.g. from the Court Room, instead of being read from the text."""
        await BillingService(self.services, self.user.id).ensure_can_spend()
        filename = sanitize_filename(f"{label}.txt", allowed_extensions=(".txt",))
        path = self._path(config.COURT_PROCEEDINGS_CATEGORY, filename)
        await self.blob_store.put(path, text.encode("utf-8"), config.CONTENT_TYPES[".txt"])
        return await self._record_and_embed(
            config.COURT_PROCEEDINGS_CATEGORY, filename, source, chunking, idempotency_key, extra=details
        )

    async def create_summary(
        self,
        folder: str,
        original: str,
        text: str,
        chunking: ChunkingCreate,
        idempotency_key: str | None,
        prompt: list[SummaryPromptCall] | None = None,
        model_label: str = "",
        thinking_label: str = "",
    ) -> tuple[DocumentRead, dict[str, Any]]:
        """Save a summary as "<original> - Summary.txt" in the original's folder, marked as its
        summary (listed under it), with the prompt it was written with, and embed it. Saving
        again replaces both."""
        await self.read_document(folder, original)  # 404 if the original is gone
        await BillingService(self.services, self.user.id).ensure_can_spend()
        stem = original.rsplit(".", 1)[0] if "." in original else original
        filename = sanitize_filename(f"{stem}{config.SUMMARY_FILENAME_SUFFIX}.txt", allowed_extensions=(".txt",))
        await self.blob_store.put(self._path(folder, filename), text.encode("utf-8"), config.CONTENT_TYPES[".txt"])
        prompt_path = build_summary_prompt_path(self.case.prefix, folder, filename)
        if prompt:
            calls = [call.model_dump(mode="json") for call in prompt]
            await self.blob_store.put(prompt_path, json.dumps({"calls": calls}).encode("utf-8"), "application/json")
        else:
            await self.blob_store.delete(prompt_path)  # an older prompt must not outlive its summary
        return await self._record_and_embed(
            folder,
            filename,
            "summary",
            chunking,
            idempotency_key,
            extra={
                "summary_of": original,
                "has_prompt": bool(prompt),
                "summary_model_label": model_label or None,
                "summary_thinking_label": thinking_label or None,
            },
        )

    async def get_summary_prompt(self, folder: str, filename: str) -> SummaryPromptRead:
        """The prompt a saved summary was written with; 404 when it wasn't kept."""
        await self._require_file(folder, filename)
        data = await self.blob_store.get(build_summary_prompt_path(self.case.prefix, folder, filename))
        if data is None:
            raise AppError(
                404, "prompt_not_saved", "The prompt wasn't kept for this summary: it was saved before Dec 11, 2026."
            )
        return SummaryPromptRead(filename=filename, calls=json.loads(data)["calls"])

    async def _record_and_embed(
        self,
        folder: str,
        filename: str,
        source: str,
        chunking: ChunkingCreate,
        idempotency_key: str | None,
        extra: dict[str, Any] | None = None,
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
                **(extra or {}),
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
            text, read_fields = await self._prepare_text(folder, filename, document_id, chunking.read_model_id)
            if read_fields:
                await self.repo.update(document_id, read_fields)
            chunks = split_text(
                text, chunk_size_chars=chunking.chunk_size_chars, chunk_overlap_chars=chunking.chunk_overlap_chars
            )
            # The enabled Embed model (503 no_embed_model if none); recorded with the document.
            embedding_model = (await self.services.embedders.get()).model_name

            async def save_progress(done: int, total: int) -> None:
                await self.repo.update(document_id, {"embedded_chunk_count": done, "total_chunk_count": total})

            await save_progress(0, len(chunks))
            # Charged once for the chunks this run embedded, even when it fails part-way (the
            # provider charged for them, and a resumed run won't embed them again).
            embedded: list[str] = []

            async def note_embedded(texts: list[str]) -> None:
                embedded.extend(texts)

            started = time.monotonic()
            try:
                async with self.services.vector_store.get_lock(self.case.prefix, folder):
                    chunk_count = await self.services.vector_store.upsert_document(
                        self.case.prefix,
                        folder,
                        document_id=document_id,
                        filename=filename,
                        chunks=chunks,
                        on_progress=save_progress,
                        on_embedded=note_embedded,
                    )
            finally:
                if embedded:
                    await BillingService(self.services, self.user.id).charge_embedding(
                        embedded, kind="document_embedding", duration_seconds=time.monotonic() - started
                    )
        except Exception as error:
            message = _error_message(error, "Embedding failed.")
            await self.repo.update(document_id, {"embedding_status": "failed", "embedding_error": message})
            raise

        fields: dict[str, Any] = {
            "embedding_status": "embedded",
            "embedding_model": embedding_model,
            "chunk_count": chunk_count,
            "char_count": len(text.strip()),
            "chunk_size_chars": chunking.chunk_size_chars,
            "chunk_overlap_chars": chunking.chunk_overlap_chars,
            "embedding_error": None if chunk_count else config.NO_TEXT_MESSAGE,
            "embedded_at": get_utc_now(),
        }
        if folder == config.COURT_PROCEEDINGS_CATEGORY:
            parsed = parse_court_proceeding(text)
            fields["header"] = parsed["header"]
            # Judges are never read from the text: they are only chosen (on upload, with the edit
            # icon, or by the Court Room), so embedding leaves them as they are. The hearing date
            # is read from the text unless one was chosen.
            existing = await self.repo.get(document_id) or {}
            fields["hearing_date"] = (
                existing.get("hearing_date")  # chosen (or given by the Court Room): kept
                if existing.get("hearing_date_iso")
                else parsed["hearing_date"] or existing.get("hearing_date") or ""
            )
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
        await ModelService(self.services).get_read_pages_spec(chunking.read_model_id)  # 422 if not one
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
        await self.blob_store.delete(self._text_path(folder, filename))
        await self.blob_store.delete(build_document_pages_path(self.case.prefix, folder, filename))
        await self.blob_store.delete(self._cleaned_path(folder, filename))
        await self.blob_store.delete(build_summary_prompt_path(self.case.prefix, folder, filename))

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
        await ModelService(self.services).get_read_pages_spec(chunking.read_model_id)  # 422 if not one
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
