"""Read Pages: a PDF's pages that are images (scans, photos, handwriting) or whose text is garbled
are rendered and transcribed by the Read Pages model chosen in Chunking settings; the other pages keep their text.
The document's text is then every page in order with "[Page n]" markers."""

from __future__ import annotations

import asyncio
import base64
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage

from app import config
from app.core.errors import AppError
from app.infra.container import Services
from app.llm.errors import find_retry_delay, is_rate_limited, reporting_model_errors
from app.llm.models import ModelSpec
from app.llm.output import get_message_text, get_usage
from app.llm.prompts import READ_PAGE_SYSTEM_PROMPT
from app.rag.pages import drop_page_numbers, find_pages_to_read, join_pages, render_pdf_pages
from app.services.billing import BillingService

logger = logging.getLogger(__name__)

Progress = Callable[[int, int], Awaitable[None]]
# Called after each batch with the pages read so far and those that came back empty, so an
# interruption (an error, a restart) keeps them: the next embedding resumes after them.
Checkpoint = Callable[[dict[int, str], dict[int, str]], Awaitable[None]]


@dataclass(frozen=True)
class PageText:
    """A PDF's text after reading its image pages. `read` holds each page read (0-based index:
    text) by `model_label`; `failed` the pages it returned nothing for (index: why), kept with
    their own text; `unread_count` pages needed reading but no Read Pages model was chosen."""

    text: str
    page_count: int
    read: dict[int, str]
    failed: dict[int, str]
    unread_count: int
    model_label: str | None

    @property
    def read_count(self) -> int:
        return len(self.read)


def build_page_message(image: bytes, filename: str, page_number: int, page_count: int) -> HumanMessage:
    encoded = base64.b64encode(image).decode("ascii")
    return HumanMessage(
        content=[
            {"type": "text", "text": f"Page {page_number} of {page_count} of {filename}. Write out this page."},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{encoded}"}},
        ]
    )


def describe_empty_reply(result: Any) -> str:
    """Why a reply came back empty, from what the provider says (e.g. RECITATION, SAFETY,
    MAX_TOKENS), or "no reason given"."""
    metadata = getattr(result, "response_metadata", None) or {}
    reason = metadata.get("finish_reason") or metadata.get("block_reason") or ""
    reason = getattr(reason, "name", reason)
    return str(reason).strip() or "no reason given"


class PagePace:
    """How many pages are read at once: READ_PAGES_CONCURRENCY until the provider says "too many
    requests", then one at a time for the rest of the document."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self._active = 0
        self._changed = asyncio.Condition()

    async def __aenter__(self) -> None:
        async with self._changed:
            await self._changed.wait_for(lambda: self._active < self.limit)
            self._active += 1

    async def __aexit__(self, *_: object) -> None:
        async with self._changed:
            self._active -= 1
            self._changed.notify_all()

    def slow_down(self) -> None:
        self.limit = 1


def get_rate_limit_wait(error: BaseException, attempt: int) -> float:
    """Google's suggested delay if it gives one, else 15 s doubling; never more than the maximum."""
    suggested = find_retry_delay(error)
    backoff = config.READ_PAGES_RATE_LIMIT_FIRST_WAIT_SECONDS * 2 ** (attempt - 1)
    return min(suggested if suggested is not None else backoff, config.READ_PAGES_RATE_LIMIT_MAX_WAIT_SECONDS)


class PageReader:
    def __init__(self, services: Services, user_id: str) -> None:
        self.services = services
        self.billing = BillingService(services, user_id)

    async def read_pdf(
        self,
        filename: str,
        data: bytes,
        on_progress: Progress | None = None,
        already_read: dict[int, str] | None = None,
        on_checkpoint: Checkpoint | None = None,
        spec: ModelSpec | None = None,
    ) -> PageText:
        """`spec`: the Read Pages model chosen in Chunking settings (None: no pages are read).
        `already_read`: pages it read on an earlier embedding (not read or charged again)."""
        pages, flags = await self.services.run_cpu_bound(find_pages_to_read, data)
        needed = [index for index, flag in enumerate(flags) if flag][: config.READ_PAGES_MAX_PAGES]
        if not needed:
            return PageText("\n".join(pages), len(pages), {}, {}, 0, None)
        if spec is None:  # nothing reads images: the text layer as it is, the pages counted as unread
            return PageText("\n".join(pages), len(pages), {}, {}, len(needed), None)
        read = {index: text for index, text in (already_read or {}).items() if index in set(needed)}
        to_read = [index for index in needed if index not in read]
        failed: dict[int, str] = {}
        if to_read:
            await self.billing.ensure_can_spend()
            model = self.services.model_factory(
                spec,
                max_tokens=config.READ_PAGES_MAX_OUTPUT_TOKENS,
                temperature=0.0,
                thinking_level=None,  # the model's default
                timeout_seconds=config.READ_PAGES_TIMEOUT_SECONDS,
            )
            if on_progress is not None:
                await on_progress(0, len(to_read))
            done = 0
            pace = PagePace(config.READ_PAGES_CONCURRENCY)
            # In batches: each is rendered in one go (the PDF goes to the process pool once a
            # batch, not once a page), then its pages are read at the same time.
            for start in range(0, len(to_read), config.READ_PAGES_CONCURRENCY):
                batch = to_read[start : start + config.READ_PAGES_CONCURRENCY]
                images = await self.services.run_cpu_bound(render_pdf_pages, data, batch, config.READ_PAGES_DPI)
                replies = await asyncio.gather(
                    *(
                        self._read_one(spec, model, image, filename, index + 1, len(pages), pace)
                        for index, image in zip(batch, images, strict=True)
                    ),
                    return_exceptions=True,
                )
                errors = [reply for reply in replies if isinstance(reply, BaseException)]
                for index, reply in zip(batch, replies, strict=True):
                    if isinstance(reply, BaseException):
                        continue
                    text, reason = reply
                    if text:
                        read[index] = text
                    else:
                        failed[index] = reason
                done += len(batch)
                if on_checkpoint is not None:
                    await on_checkpoint(read, failed)  # pages read before a failure are kept
                if errors:
                    raise keeping_pages_note(errors[0], len(read), len(needed)) from errors[0]
                if on_progress is not None:
                    await on_progress(done, len(to_read))
        texts = []
        for index, (text, flag) in enumerate(zip(pages, flags, strict=True)):
            if index in read:
                texts.append(read[index])
            elif index in failed:
                own = drop_page_numbers(text).strip()
                note = f"[{spec.label} could not read this page's image ({failed[index]})"
                texts.append(f"{note}; its own text follows]\n{own}" if own else f"{note}]")
            else:
                texts.append(drop_page_numbers(text) if flag else text)
        return PageText(join_pages(texts), len(pages), read, failed, 0, spec.label)

    async def _read_one(
        self,
        spec: ModelSpec,
        model: Any,
        image: bytes,
        filename: str,
        page_number: int,
        page_count: int,
        pace: PagePace | None = None,
    ) -> tuple[str, str]:
        """(text, "") or, when every attempt came back empty, ("", why). Each attempt is charged."""
        messages = [
            SystemMessage(content=READ_PAGE_SYSTEM_PROMPT),
            build_page_message(image, filename, page_number, page_count),
        ]
        reason = "no reason given"
        for _ in range(config.READ_PAGES_ATTEMPTS):
            started = time.monotonic()
            result = await self._invoke_patiently(spec, model, messages, page_number, pace or PagePace(1))
            await self.billing.charge(
                model_id=spec.id,
                model_label=spec.label,
                kind="read_pages",
                usage=get_usage(result, prompt_chars=len(READ_PAGE_SYSTEM_PROMPT) + 3_000),
                duration_seconds=time.monotonic() - started,
            )
            text = get_message_text(result).strip()
            if text:
                return text, ""
            reason = describe_empty_reply(result)
            logger.warning("Read Pages returned nothing", extra={"fields": {"page": page_number, "reason": reason}})
        return "", reason

    @staticmethod
    async def _invoke_patiently(
        spec: ModelSpec, model: Any, messages: list[Any], page_number: int, pace: PagePace
    ) -> Any:
        """One reading of a page. "Too many requests": wait and try again (one page at a time from
        then on), up to READ_PAGES_RATE_LIMIT_ATTEMPTS; any other failure, or a daily quota, ends it."""
        for attempt in range(1, config.READ_PAGES_RATE_LIMIT_ATTEMPTS + 1):
            try:
                async with pace:
                    with reporting_model_errors(spec.label, spec.provider):
                        return await model.ainvoke(
                            messages, config={"run_name": "read_page", "tags": ["read_pages", spec.id]}
                        )
            except AppError as error:
                cause = error.__cause__
                if cause is None or not is_rate_limited(cause) or attempt == config.READ_PAGES_RATE_LIMIT_ATTEMPTS:
                    raise
                pace.slow_down()
                wait = get_rate_limit_wait(cause, attempt)
                logger.warning(
                    "Read Pages rate limited; waiting",
                    extra={"fields": {"page": page_number, "attempt": attempt, "wait_seconds": wait}},
                )
                await asyncio.sleep(wait)
        raise AssertionError("unreachable")


def keeping_pages_note(error: BaseException, read_count: int, needed_count: int) -> BaseException:
    """The error that stopped the reading, saying the pages read so far are kept."""
    if not isinstance(error, AppError) or not isinstance(error.detail, dict):
        return error
    note = (
        f" The {read_count} of {needed_count} pages read so far are kept: click the scanner icon again "
        "to read the rest."
        if read_count
        else ""
    )
    return AppError(error.status_code, str(error.detail["code"]), str(error.detail["message"]) + note)
