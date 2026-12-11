"""Analyze Judgement: a structured critique by a retired-judge persona, run as a job.

Short judgements: one call.  Long ones: map-reduce --
  map    ANALYSIS_MAP_PROMPT | model   over sequential excerpts (bounded concurrency)
  reduce ANALYSIS_REDUCE_PROMPT | model  over all excerpt notes + retrieved context
Progress ("excerpt 3 of 10") and cancel are checked between steps; finished
analyses are saved to Firestore so they can be revisited without re-running.
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.infra.container import Services
from app.jobs.runner import JobContext, build_job_id
from app.llm.errors import reporting_model_errors
from app.llm.models import ModelSpec, choose_background_level
from app.llm.output import Usage, get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import ANALYSIS_MAP_PROMPT, ANALYSIS_REDUCE_PROMPT, ANALYSIS_SINGLE_PROMPT
from app.rag.context import build_sources, format_sources, select_hits
from app.rag.rerank import Reranker
from app.rag.retrieval import retrieve_passages
from app.rag.text import split_sequential
from app.repositories.analyses import AnalysisRepository
from app.repositories.base import get_utc_now
from app.schemas.analyses import AnalysisCreate, AnalysisRead, JudgementRead
from app.services.billing import BillingService
from app.services.documents import DocumentService, validate_filename
from app.services.models import ModelService
from app.services.pdf_export import render_analysis_pdf

logger = logging.getLogger(__name__)


def to_analysis_read(record: dict[str, Any]) -> AnalysisRead:
    return AnalysisRead(
        id=record["id"],
        judgement_filename=record["judgement_filename"],
        model_label=record["model_label"],
        created_at=record["created_at"],
        text=record["text"],
        is_cut_off=record["is_cut_off"],
        warnings=list(record["warnings"]),
    )


class AnalysisService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.case = case
        self.user = user
        self.repo = AnalysisRepository(services.db)

    async def list_judgements(self) -> list[JudgementRead]:
        """PDFs in the Judgement folder. Analysis reads the judgement's text itself, so
        it needn't be embedded (only the other folders it is checked against are searched)."""
        documents = DocumentService(self.services, self.case, self.user)
        return [
            JudgementRead(filename=filename)
            for filename in await documents.list_filenames(config.JUDGEMENT_CATEGORY)
            if filename.lower().endswith(".pdf")
        ]

    async def list_analyses(self, judgement_filename: str) -> list[AnalysisRead]:
        records = await self.repo.list_for(self.user.id, self.case.id, judgement_filename)
        return [to_analysis_read(record) for record in records]

    async def _get_owned(self, analysis_id: str) -> dict[str, Any]:
        record = await self.repo.get(analysis_id)
        if record is None or record.get("user_id") != self.user.id or record.get("case_id") != self.case.id:
            raise AppError(404, "analysis_not_found", "Analysis not found.")
        return record

    async def get_analysis(self, analysis_id: str) -> AnalysisRead:
        return to_analysis_read(await self._get_owned(analysis_id))

    async def delete_analysis(self, analysis_id: str) -> None:
        await self._get_owned(analysis_id)
        await self.repo.delete(analysis_id)

    async def render_pdf(self, analysis_id: str) -> tuple[bytes, str]:
        record = await self._get_owned(analysis_id)
        data = render_analysis_pdf(
            judgement_filename=record.get("judgement_filename", ""),
            model_label=record["model_label"],
            created_at=record.get("created_at", ""),
            text=record.get("text", ""),
        )
        timestamp = (record.get("created_at") or "analysis").replace(":", "-").replace(".", "-").replace("+", "_")
        return data, f"judgement-analysis-{timestamp}.pdf"

    # ---- job ----------------------------------------------------------------------

    async def start_analysis(self, body: AnalysisCreate, idempotency_key: str | None) -> dict[str, Any]:
        filename, thinking_level = body.judgement_filename, body.thinking_level
        validate_filename(filename)
        if filename not in {judgement.filename for judgement in await self.list_judgements()}:
            raise AppError(404, "judgement_not_found", f"'{filename}' is not in this case's Judgement folder.")
        await BillingService(self.services, self.user.id).ensure_can_spend()
        models = ModelService(self.services)
        spec = await models.get_spec_with_level(body.model_id, thinking_level)
        reranker = (
            self.services.reranker_factory(await models.get_rerank_spec(body.rerank_model_id))
            if body.rerank_model_id
            else None
        )
        max_output_tokens = await models.get_max_output_tokens(spec, body.max_output_tokens)
        # Build both clients now so a missing API key is a 503 here, not a failed job.
        map_model = self.services.model_factory(
            spec,
            max_tokens=config.ANALYSIS_MAP_MAX_OUTPUT_TOKENS,
            temperature=config.EXTRACTION_TEMPERATURE,
            # The map step only takes notes, so it uses the background level, not the user's.
            thinking_level=choose_background_level(spec, config.BACKGROUND_THINKING_LEVEL),
        )
        reduce_model = self.services.model_factory(
            spec,
            max_tokens=max_output_tokens,
            temperature=config.ANALYSIS_TEMPERATURE,
            thinking_level=thinking_level,
        )
        return await self.services.job_runner.submit(
            job_id=build_job_id(self.user.id, idempotency_key),
            user_id=self.user.id,
            case_id=self.case.id,
            job_type="analyze_judgement",
            params={"judgement_filename": filename, "model_id": spec.id},
            work=lambda job: self._run_analysis(
                job, filename, spec, map_model, reduce_model, reranker, max_output_tokens
            ),
        )

    async def _run_analysis(
        self,
        job: JobContext,
        filename: str,
        spec: ModelSpec,
        map_model: Any,
        reduce_model: Any,
        reranker: Reranker | None,
        max_output_tokens: int,
    ) -> dict[str, Any]:
        await job.report_progress(0, 1, "Reading the judgement")
        documents = DocumentService(self.services, self.case, self.user)
        text = await documents.get_text(config.JUDGEMENT_CATEGORY, filename)
        if not text.strip():
            raise AppError(422, "no_text", "Could not extract any text from this PDF (scanned PDFs are not supported).")
        if len(text) > config.JUDGEMENT_MAX_CHARS:
            job.warnings.append(
                f"This judgement is extraordinarily long ({len(text):,} characters); only the first "
                f"{config.JUDGEMENT_MAX_CHARS:,} characters were analysed."
            )
            text = text[: config.JUDGEMENT_MAX_CHARS]

        await job.report_progress(0, 1, "Retrieving related case material")
        found = await retrieve_passages(
            self.services.vector_store,
            self.case.prefix,
            list(config.ANALYSIS_CONTEXT_CATEGORIES),
            text[: config.ANALYSIS_SEARCH_SEED_CHARS],
            passage_count=config.ANALYSIS_PASSAGE_COUNT,
            reranker=reranker,
        )
        job.warnings.extend(found.warnings)
        billing = BillingService(self.services, self.user.id)
        if found.embedded_query:
            await billing.charge_embedding(
                [found.embedded_query], kind="query_embedding", duration_seconds=found.search_seconds
            )
        if reranker is not None:
            await billing.charge(
                model_id=reranker.model_id,
                model_label=reranker.label,
                kind="rerank",
                usage=found.rerank_usage,
                search_count=found.rerank_search_count,
                duration_seconds=found.rerank_seconds,
            )
        context_text = format_sources(build_sources(select_hits(found.hits, max_chars=config.RAG_MAX_CONTEXT_CHARS)))

        excerpts = split_sequential(
            text,
            size_chars=config.JUDGEMENT_MAP_EXCERPT_CHARS,
            overlap_chars=config.JUDGEMENT_MAP_EXCERPT_OVERLAP_CHARS,
        )
        if len(excerpts) > config.JUDGEMENT_MAP_MAX_EXCERPTS:
            job.warnings.append(
                f"This judgement is unusually long ({len(excerpts)} excerpts); only the first "
                f"{config.JUDGEMENT_MAP_MAX_EXCERPTS} excerpts were analysed."
            )
            excerpts = excerpts[: config.JUDGEMENT_MAP_MAX_EXCERPTS]

        run_config = {
            "tags": ["analysis", spec.id],
            "metadata": {"user_id": self.user.id, "case_id": self.case.id, "judgement_filename": filename},
        }
        usage = Usage()
        writing_started = time.monotonic()
        total_steps = 1 if len(excerpts) <= 1 else len(excerpts) + 1

        if len(excerpts) <= 1:
            await job.report_progress(0, total_steps, "Writing the critique")
            inputs = {"filename": filename, "judgement_text": text, "context": context_text}
            with reporting_model_errors(spec.label, spec.provider):
                result = await (ANALYSIS_SINGLE_PROMPT | reduce_model).ainvoke(
                    inputs, config={**run_config, "run_name": "analysis_single"}
                )
            usage += get_usage(result, prompt_chars=sum(len(value) for value in inputs.values()))
        else:
            notes, usage = await self._map_excerpts(
                job, excerpts, filename, map_model, spec, run_config, total_steps, writing_started
            )
            await job.report_progress(len(excerpts), total_steps, "Synthesising the final critique")
            inputs = {
                "filename": filename,
                "total": str(len(excerpts)),
                "notes": "\n\n".join(notes),
                "context": context_text,
            }
            with reporting_model_errors(spec.label, spec.provider):
                result = await (ANALYSIS_REDUCE_PROMPT | reduce_model).ainvoke(
                    inputs, config={**run_config, "run_name": "analysis_reduce"}
                )
            usage += get_usage(result, prompt_chars=sum(len(value) for value in inputs.values()))

        answer = get_message_text(result)
        is_cut_off = has_hit_output_limit(result)
        await self._record_usage(spec, usage, is_cut_off, time.monotonic() - writing_started)
        if not answer.strip():
            raise AppError(502, "empty_answer", "The model returned no analysis. Try again or choose another model.")
        if is_cut_off:
            job.warnings.append(f"The critique reached the {max_output_tokens}-token output limit and is cut off.")

        analysis_id = str(uuid.uuid4())
        await self.repo.create(
            analysis_id,
            {
                "user_id": self.user.id,
                "case_id": self.case.id,
                "judgement_filename": filename,
                "model_label": spec.label,
                "model_id": spec.id,
                "text": answer,
                "is_cut_off": is_cut_off,
                "warnings": job.warnings,
                "created_at": get_utc_now(),
            },
        )
        await job.report_progress(total_steps, total_steps, "Done")
        return {"analysis_id": analysis_id}

    async def _map_excerpts(
        self,
        job: JobContext,
        excerpts: list[str],
        filename: str,
        model: Any,
        spec: ModelSpec,
        run_config: dict[str, Any],
        total_steps: int,
        started: float,
    ) -> tuple[list[str], Usage]:
        chain = ANALYSIS_MAP_PROMPT | model
        semaphore = asyncio.Semaphore(max(1, config.ANALYSIS_MAP_CONCURRENCY))
        notes: list[str | None] = [None] * len(excerpts)
        spent = Usage()
        finished_count = 0

        async def read_excerpt(index: int, excerpt: str) -> None:
            nonlocal finished_count, spent
            async with semaphore:
                job.raise_if_cancelled()
                inputs = {
                    "filename": filename,
                    "index": str(index + 1),
                    "total": str(len(excerpts)),
                    "excerpt": excerpt,
                }
                with reporting_model_errors(spec.label, spec.provider):
                    message = await chain.ainvoke(
                        inputs, config={**run_config, "run_name": f"analysis_map_{index + 1}"}
                    )
            spent += get_usage(message, prompt_chars=len(excerpt))
            if has_hit_output_limit(message):
                job.warnings.append(f"Notes for excerpt {index + 1} reached their output limit and are incomplete.")
            notes[index] = f"--- Notes from excerpt {index + 1}/{len(excerpts)} ---\n{get_message_text(message)}"
            finished_count += 1
            await job.report_progress(finished_count, total_steps, f"Read excerpt {finished_count} of {len(excerpts)}")

        tasks = [asyncio.create_task(read_excerpt(index, excerpt)) for index, excerpt in enumerate(excerpts)]
        try:
            await asyncio.gather(*tasks)
        except BaseException:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await self._record_usage(spec, spent, False, time.monotonic() - started)  # charge what was spent
            raise
        return [note or "" for note in notes], spent

    async def _record_usage(self, spec: ModelSpec, usage: Usage, is_cut_off: bool, seconds: float) -> None:
        if usage.input_tokens or usage.output_tokens:
            await BillingService(self.services, self.user.id).charge(
                model_id=spec.id,
                model_label=spec.label,
                kind="analysis",
                usage=usage,
                is_cut_off=is_cut_off,
                duration_seconds=seconds,
            )
