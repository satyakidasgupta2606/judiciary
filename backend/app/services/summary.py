"""Summarize one document, big or small, section by section from its raw text (no retrieval):
split at paragraph breaks into parts of ~22,000 tokens (a short document is one part), each part
written up with its own budget, joined in order under headings with no combining step to shorten
them, and a short overview on top when there are several parts."""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import Any

from langchain_core.prompts import ChatPromptTemplate

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.infra.container import Services
from app.llm.errors import reporting_model_errors
from app.llm.models import ModelSpec, choose_background_level
from app.llm.output import Usage, get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import SUMMARY_OVERVIEW_PROMPT, SUMMARY_PART_PROMPT
from app.schemas.documents import SummaryCreate, SummaryPromptCall, SummaryRead
from app.services.billing import BillingService
from app.services.chat import build_prompt_record
from app.services.documents import DocumentService
from app.services.models import ModelService


def split_into_parts(text: str, part_chars: int, overlap_chars: int) -> list[str]:
    """Roughly equal parts of at most `part_chars`, each ending at a paragraph (else line,
    else sentence) break where one is near, and starting `overlap_chars` before the last ended."""
    if len(text) <= part_chars:
        return [text]
    count = -(-len(text) // (part_chars - overlap_chars))
    target = -(-len(text) // count) + overlap_chars
    parts: list[str] = []
    start = 0
    while start < len(text):
        end = min(len(text), start + min(target, part_chars))
        if end < len(text):
            window = text[end - target // 5 : end]  # look for a break in the last fifth
            for separator in ("\n\n", "\n", ". "):
                found = window.rfind(separator)
                if found != -1:
                    end = end - len(window) + found + len(separator)
                    break
        parts.append(text[start:end])
        if end >= len(text):
            break
        start = max(end - overlap_chars, start + 1)
    return parts


@dataclass
class _Call:
    label: str
    text: str
    usage: Usage
    is_cut_off: bool
    prompt: dict[str, Any]


class SummaryService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.case = case
        self.user = user
        self.documents = DocumentService(services, case, user)
        self.billing = BillingService(services, user.id)
        self._cost = 0  # micro-USD charged for this summary's calls

    async def summarize(self, folder: str, filename: str, body: SummaryCreate) -> SummaryRead:
        await self.documents.read_document(folder, filename)  # 404 if it's gone
        await self.billing.ensure_can_spend()
        text = (await self.documents.get_text(folder, filename)).strip()
        if not text:
            raise AppError(422, "no_text", f"'{filename}' has no text to summarise (a scanned image?).")

        warnings: list[str] = []
        sent = text[: config.SUMMARY_MAX_DOCUMENT_CHARS]
        if len(sent) < len(text):
            warnings.append(f"The document is {len(text):,} characters; only the first {len(sent):,} were summarised.")
        models = ModelService(self.services)
        spec = await models.get_spec_with_level(body.model_id, None)
        # Thinking spends the output budget too, so use the model's lowest level.
        thinking_level = choose_background_level(spec, config.BACKGROUND_THINKING_LEVEL)
        thinking_label = thinking_level or ("model's default" if spec.is_reasoning_model else "none")
        part_tokens = await models.get_max_output_tokens(spec, config.SUMMARY_PART_MAX_OUTPUT_TOKENS)
        part_model = self.services.model_factory(
            spec,
            max_tokens=part_tokens,
            temperature=config.SUMMARY_TEMPERATURE,
            thinking_level=thinking_level,
            timeout_seconds=config.SUMMARY_TIMEOUT_SECONDS,
        )
        parts = split_into_parts(sent, config.SUMMARY_PART_CHARS, config.SUMMARY_PART_OVERLAP_CHARS)
        total = len(parts)
        limiter = asyncio.Semaphore(config.SUMMARY_CONCURRENCY)

        async def write_part(index: int, part: str) -> _Call:
            inputs = {
                "filename": filename,
                "document_text": part,
                "part_note": f"PART {index} OF {total} (in order; parts overlap slightly):" if total > 1 else "",
                "unit": "part" if total > 1 else "document",
            }
            async with limiter:
                call = await self._call(spec, part_model, SUMMARY_PART_PROMPT, inputs, f"summary_part_{index}")
            call.label = f"Part {index} of {total} of the document" if total > 1 else "The document"
            return call

        calls = list(await asyncio.gather(*(write_part(n, part) for n, part in enumerate(parts, 1))))
        sections = [call.text for call in calls]
        if total > 1:
            overview_model = self.services.model_factory(
                spec,
                max_tokens=await models.get_max_output_tokens(spec, config.SUMMARY_OVERVIEW_MAX_OUTPUT_TOKENS),
                temperature=config.SUMMARY_TEMPERATURE,
                thinking_level=thinking_level,
            )
            notes = "\n\n".join(f"PART {n} OF {total}:\n{section}" for n, section in enumerate(sections, 1))
            overview = await self._call(
                spec,
                overview_model,
                SUMMARY_OVERVIEW_PROMPT,
                {"filename": filename, "notes": notes, "total": str(total)},
                "summary_overview",
            )
            overview.label = "The overview"
            calls.append(overview)
            summary = "\n\n".join(
                [f"# Overview\n\n{overview.text}"]
                + [f"# Part {n} of {total}\n\n{section}" for n, section in enumerate(sections, 1)]
            )
            warnings.append(f"Written up in {total} parts of the document, each with up to {part_tokens:,} tokens.")
        else:
            summary = sections[0]
        if not summary.strip():
            raise AppError(502, "empty_answer", "The model returned no summary. Try again or choose another model.")
        cut_parts = [str(n) for n, call in enumerate(calls[:total], 1) if call.is_cut_off]
        if cut_parts:
            where = f"Part {', '.join(cut_parts)}" if total > 1 else "The summary"
            warnings.append(f"{where} reached the {part_tokens:,}-token limit and may end mid-sentence.")
        usage = sum((call.usage for call in calls), Usage())
        return SummaryRead(
            filename=filename,
            summary=summary,
            model_label=spec.label,
            document_chars=len(text),
            sent_chars=len(sent),
            part_count=total,
            thinking_label=thinking_label,
            max_output_tokens=part_tokens,
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            cost_micro_usd=self._cost,
            is_cut_off=bool(cut_parts),
            warnings=warnings,
            prompt=[
                SummaryPromptCall(
                    label=call.label, messages=call.prompt["messages"], is_truncated=call.prompt["is_truncated"]
                )
                for call in calls
            ],
        )

    async def _call(
        self, spec: ModelSpec, model: Any, prompt: ChatPromptTemplate, inputs: dict[str, str], run_name: str
    ) -> _Call:
        """One model call, charged on its own (kind "summary"), with its prompt kept for the view."""
        started = time.monotonic()
        with reporting_model_errors(spec.label, spec.provider):
            result = await (prompt | model).ainvoke(
                inputs,
                config={
                    "run_name": run_name,
                    "tags": ["summary", spec.id],
                    "metadata": {"user_id": self.user.id, "case_id": self.case.id, "filename": inputs["filename"]},
                },
            )
        usage = get_usage(result, prompt_chars=sum(len(value) for value in inputs.values()))
        is_cut_off = has_hit_output_limit(result)
        self._cost += await self.billing.charge(
            model_id=spec.id,
            model_label=spec.label,
            kind="summary",
            usage=usage,
            is_cut_off=is_cut_off,
            duration_seconds=time.monotonic() - started,
        )
        record = build_prompt_record(prompt.format_messages(**inputs), max_chars=config.SUMMARY_PROMPT_VIEW_MAX_CHARS)
        return _Call("", get_message_text(result).strip(), usage, is_cut_off, record)
