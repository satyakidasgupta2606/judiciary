"""Case -> New Writ Petition: a writ petition drafted from the input documents, one section at a
time (each with its own prompt: Role, Task, Inputs, Strict Rules, all editable on the page),
run as a job, saved as one PDF in the case's Writ Petition folder, and searchable per case.

Steps: input PDFs not cleaned yet are cleaned first (scanned, handwritten or garbled pages read
by the Read Pages model, as the scanner icon does), their text is gathered, then each section is
drafted in order, seeing the sections already drafted so names, dates and Annexure numbers agree."""

from __future__ import annotations

import logging
import re
import time
import uuid
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.parties import split_party_names
from app.domain.paths import build_document_id, build_document_path, sanitize_filename
from app.infra.container import Services
from app.jobs.runner import JobContext, build_job_id
from app.llm.errors import reporting_model_errors
from app.llm.models import ModelSpec
from app.llm.output import Usage, get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import WRIT_SECTION_PROMPT, WRIT_SECTION_SYSTEM_SUFFIX
from app.repositories.base import get_utc_now
from app.repositories.documents import DocumentRepository
from app.repositories.writ_petitions import WritPetitionRepository
from app.schemas.writ_petitions import (
    WritPetitionCreate,
    WritPetitionPart,
    WritPetitionRead,
    WritPetitionSummary,
    WritSection,
)
from app.services.billing import BillingService
from app.services.cases import format_case_block
from app.services.documents import DocumentService, validate_filename
from app.services.models import ModelService
from app.services.pdf_export import render_writ_petition_pdf

logger = logging.getLogger(__name__)


def default_sections() -> list[WritSection]:
    return [WritSection.model_validate(section) for section in config.WRIT_PETITION_SECTIONS]


def to_writ_petition_read(record: dict[str, Any]) -> WritPetitionRead:
    return WritPetitionRead(
        id=record["id"],
        title=record.get("title", ""),
        filename=record.get("filename", ""),
        created_at=record.get("created_at", ""),
        model_label=record.get("model_label", ""),
        input_files=list(record.get("input_files") or []),
        sections=[WritPetitionPart.model_validate(part) for part in record.get("sections") or []],
        is_cut_off=bool(record.get("is_cut_off")),
        warnings=list(record.get("warnings") or []),
    )


def find_excerpt(record: dict[str, Any], words: list[str]) -> str:
    """Where the first search word appears in the petition's text (or its opening)."""
    text = "\n".join(str(part.get("text", "")) for part in record.get("sections") or [])
    flat = re.sub(r"\s+", " ", text).strip()
    size = config.WRIT_PETITION_EXCERPT_CHARS
    for word in words:
        at = flat.lower().find(word)
        if at >= 0:
            start = max(0, at - size // 3)
            return ("…" if start else "") + flat[start : start + size] + ("…" if start + size < len(flat) else "")
    return flat[:size] + ("…" if len(flat) > size else "")


def matches(record: dict[str, Any], words: list[str]) -> bool:
    """Every search word is in the petition's title, file name, input file names or text."""
    haystack = " ".join(
        [
            str(record.get("title", "")),
            str(record.get("filename", "")),
            " ".join(record.get("input_files") or []),
            " ".join(str(part.get("text", "")) for part in record.get("sections") or []),
        ]
    ).lower()
    return all(word in haystack for word in words)


class WritPetitionService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.case = case
        self.user = user
        self.repo = WritPetitionRepository(services.db)
        self.documents = DocumentService(services, case, user)

    # ---- search, read, delete ------------------------------------------------------

    async def search(self, query: str) -> list[WritPetitionSummary]:
        words = [word for word in query.lower().split() if word]
        records = await self.repo.list_for_case(self.case.id)
        return [
            WritPetitionSummary(
                id=record["id"],
                title=record.get("title", ""),
                filename=record.get("filename", ""),
                created_at=record.get("created_at", ""),
                model_label=record.get("model_label", ""),
                input_files=list(record.get("input_files") or []),
                excerpt=find_excerpt(record, words),
            )
            for record in records
            if matches(record, words)
        ]

    async def _get_own_case(self, petition_id: str) -> dict[str, Any]:
        record = await self.repo.get(petition_id)
        if record is None or record.get("case_id") != self.case.id:
            raise AppError(404, "writ_petition_not_found", "Writ petition not found.")
        return record

    async def get(self, petition_id: str) -> WritPetitionRead:
        return to_writ_petition_read(await self._get_own_case(petition_id))

    async def delete(self, petition_id: str) -> None:
        """Deletes the petition and its PDF in the Writ Petition folder."""
        record = await self._get_own_case(petition_id)
        filename = str(record.get("filename") or "")
        if filename and filename in await self.documents.list_filenames(config.WRIT_PETITION_FOLDER):
            await self.documents.delete_document(config.WRIT_PETITION_FOLDER, filename)
        await self.repo.delete(petition_id)

    # ---- the job ---------------------------------------------------------------------

    async def start(self, body: WritPetitionCreate, idempotency_key: str | None) -> dict[str, Any]:
        inputs = list(dict.fromkeys((item.category, item.filename) for item in body.inputs))
        for category, filename in inputs:
            validate_filename(filename)
            await self.documents.validate_folder(category)
            if filename not in await self.documents.list_filenames(category):
                raise AppError(404, "input_not_found", f"'{filename}' is not in this case's {category} folder.")
        keys = [section.key for section in body.sections]
        if len(set(keys)) != len(keys):
            raise AppError(422, "duplicate_section", "Each section can appear once.")
        await BillingService(self.services, self.user.id).ensure_can_spend()
        models = ModelService(self.services)
        spec = await models.get_spec_with_level(body.model_id, body.thinking_level)
        read_spec = await models.get_read_pages_spec(body.read_model_id) if body.is_scanning else None
        max_output_tokens = await models.get_max_output_tokens(spec, config.MAX_OUTPUT_TOKENS_RANGE[1])
        model = self.services.model_factory(
            spec,
            max_tokens=max_output_tokens,
            temperature=config.WRIT_PETITION_TEMPERATURE,
            thinking_level=body.thinking_level,
        )
        title = body.title or f"Writ Petition — {self.case.record.get('case_number') or self.case.id}"
        return await self.services.job_runner.submit(
            job_id=build_job_id(self.user.id, idempotency_key),
            user_id=self.user.id,
            case_id=self.case.id,
            job_type="draft_writ_petition",
            params={"model_id": spec.id, "inputs": [f"{category}/{filename}" for category, filename in inputs]},
            work=lambda job: self._run(job, title, inputs, body.sections, spec, model, read_spec, body.is_scanning),
        )

    async def _run(
        self,
        job: JobContext,
        title: str,
        inputs: list[tuple[str, str]],
        sections: list[WritSection],
        spec: ModelSpec,
        model: Any,
        read_spec: ModelSpec | None,
        is_scanning: bool,
    ) -> dict[str, Any]:
        total = len(inputs) + len(sections) + 1
        step = 0
        documents_text = await self._read_inputs(job, inputs, read_spec, is_scanning, total)
        step = len(inputs)
        billing = BillingService(self.services, self.user.id)
        case_block = format_case_block(self.case.record)
        drafted: list[dict[str, str]] = []
        is_cut_off = False
        for section in sections:
            job.raise_if_cancelled()
            await job.report_progress(step, total, f"Drafting the {section.title}")
            inputs_text = {
                "role": section.role or "You are an experienced Indian litigation lawyer.",
                "suffix": WRIT_SECTION_SYSTEM_SUFFIX,
                "title": section.title,
                "task": section.task,
                "inputs": section.inputs or "None given: take them from the case details and documents.",
                "rules": section.rules or "None given.",
                "case_block": case_block,
                "documents": documents_text,
                "drafted": "\n\n".join(f"=== {part['title']} ===\n{part['text']}" for part in drafted)
                or "None yet: this is the first section.",
            }
            started = time.monotonic()
            with reporting_model_errors(spec.label, spec.provider):
                message = await (WRIT_SECTION_PROMPT | model).ainvoke(
                    inputs_text,
                    config={
                        "run_name": f"writ_petition_{section.key}",
                        "tags": ["writ_petition", spec.id],
                        "metadata": {"user_id": self.user.id, "case_id": self.case.id},
                    },
                )
            usage: Usage = get_usage(message, prompt_chars=sum(len(value) for value in inputs_text.values()))
            section_cut_off = has_hit_output_limit(message)
            await billing.charge(
                model_id=spec.id,
                model_label=spec.label,
                kind="writ_petition",
                usage=usage,
                is_cut_off=section_cut_off,
                duration_seconds=time.monotonic() - started,
            )
            text = get_message_text(message).strip()
            if not text:
                raise AppError(502, "empty_answer", f"The model wrote nothing for the {section.title}. Try again.")
            if section_cut_off:
                is_cut_off = True
                job.warnings.append(f"The {section.title} reached the model's output limit and is cut off.")
            drafted.append({"key": section.key, "title": section.title, "text": text})
            step += 1

        await job.report_progress(step, total, "Saving the PDF")
        pdf = await self.services.run_cpu_bound(
            render_writ_petition_pdf, title, [(part["title"], part["text"]) for part in drafted]
        )
        created_at = get_utc_now()
        stamp = created_at[:16].replace("T", " ").replace(":", ".")
        filename = sanitize_filename(f"{title} {stamp}.pdf", allowed_extensions=(".pdf",))
        await self._save_pdf(filename, pdf, created_at)
        petition_id = str(uuid.uuid4())
        await self.repo.create(
            petition_id,
            {
                "case_id": self.case.id,
                "user_id": self.user.id,
                "title": title,
                "filename": filename,
                "created_at": created_at,
                "model_id": spec.id,
                "model_label": spec.label,
                "input_files": [filename for _, filename in inputs],
                "sections": drafted,
                "is_cut_off": is_cut_off,
                "warnings": list(job.warnings),
            },
        )
        await job.report_progress(total, total, "Done")
        return {"writ_petition_id": petition_id, "filename": filename}

    async def _read_inputs(
        self,
        job: JobContext,
        inputs: list[tuple[str, str]],
        read_spec: ModelSpec | None,
        is_scanning: bool,
        total: int,
    ) -> str:
        """Cleans input PDFs not cleaned yet (when scanning), then gathers their text."""
        records = DocumentRepository(self.services.db)
        parts: list[str] = []
        budget = config.WRIT_PETITION_INPUT_MAX_CHARS
        for index, (category, filename) in enumerate(inputs):
            job.raise_if_cancelled()
            document_id = build_document_id(self.case.id, category, filename)
            record = await records.get(document_id) or {}
            status = record.get("cleaning_status")
            if is_scanning and filename.lower().endswith(".pdf") and status not in ("cleaned", "not_required"):
                await job.report_progress(index, total, f"Scanning {filename}")
                await records.update(document_id, {"cleaning_status": "cleaning", "cleaning_error": None})
                try:
                    await self.documents.clean_document(category, filename, document_id, read_spec)
                except Exception as error:
                    await records.update(document_id, {"cleaning_status": status or "not_done"})
                    if isinstance(error, AppError):
                        raise
                    raise AppError(502, "scan_failed", f"Couldn't scan '{filename}'. Try again.") from error
            await job.report_progress(index, total, f"Reading {filename}")
            text = (await self.documents.get_text(category, filename)).strip()
            if not text:
                job.warnings.append(f"No text could be read from '{filename}'.")
                continue
            if len(text) > budget:
                job.warnings.append(f"'{filename}' was cut: the input documents are longer than the model reads.")
                text = text[:budget]
            budget -= len(text)
            parts.append(f"=== {filename} ({category}) ===\n{text}")
            if budget <= 0:
                skipped = [name for _, name in inputs[index + 1 :]]
                if skipped:
                    job.warnings.append(f"Not read (too long together): {', '.join(skipped)}.")
                break
        if not parts:
            raise AppError(422, "no_text", "No text could be read from the input documents.")
        return "\n\n".join(parts)

    async def _save_pdf(self, filename: str, data: bytes, created_at: str) -> None:
        """Into the case's Writ Petition folder, filed by the petitioners; nothing to clean."""
        path = build_document_path(self.case.prefix, config.WRIT_PETITION_FOLDER, filename)
        await self.services.blob_store.put(path, data, config.CONTENT_TYPES[".pdf"])
        petitioners = split_party_names(str(self.case.record.get("petitioners") or ""))
        await DocumentRepository(self.services.db).save(
            build_document_id(self.case.id, config.WRIT_PETITION_FOLDER, filename),
            {
                "case_id": self.case.id,
                "category": config.WRIT_PETITION_FOLDER,
                "filename": filename,
                "uploaded_at": created_at,
                "uploaded_by": self.user.id,
                "source": "writ_petition",
                "embedding_status": "pending",
                "cleaning_status": "not_required",
                "filed_by_side": "petitioner" if petitioners else None,
                "filed_by": petitioners,
            },
        )
