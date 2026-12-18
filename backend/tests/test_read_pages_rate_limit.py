"""Reading pages waits out a per-minute rate limit (one page at a time from then on), stops at
once on a daily quota, and keeps the pages read before it stopped."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from google.genai import errors as google_errors
from httpx import AsyncClient
from langchain_google_genai.chat_models import ChatGoogleGenerativeAIError

from app import config
from app.llm.errors import describe_model_error, find_retry_delay, is_rate_limited
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import clean
from tests.test_read_pages import AFFIDAVIT_LINES, PickyReader, add_read_pages_model, make_scanned_pdf


def google_429(quota_id: str, retry_delay: str | None = "0.01s") -> Exception:
    """A 429 as the Gemini API returns it, wrapped as LangChain raises it."""
    details: list[dict[str, Any]] = [
        {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            "violations": [
                {
                    "quotaMetric": "generativelanguage.googleapis.com/generate_content_free_tier_requests",
                    "quotaId": quota_id,
                    "quotaValue": "15" if "PerMinute" in quota_id else "1000",
                }
            ],
        }
    ]
    if retry_delay:
        details.append({"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": retry_delay})
    body = {
        "error": {
            "code": 429,
            "message": (
                "You exceeded your current quota, please check your plan and billing details. For more "
                "information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.\n"
                "* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, "
                "limit: 15, model: gemini-3.5-flash-lite"
            ),
            "status": "RESOURCE_EXHAUSTED",
            "details": details,
        }
    }
    cause = google_errors.ClientError(429, body)
    try:
        raise ChatGoogleGenerativeAIError(f"Error calling model: {cause}") from cause
    except ChatGoogleGenerativeAIError as error:
        return error


PER_MINUTE = "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"
PER_DAY = "GenerateRequestsPerDayPerProjectPerModel-FreeTier"


class LimitedReader(PickyReader):
    """Like Gemini's free tier: refuses with a 429 the first `refusals` times, and counts how many
    pages it is asked for at the same moment."""

    def __init__(self, refusals: int, quota_id: str = PER_MINUTE) -> None:
        super().__init__(empty_pages=set())
        self.refusals = refusals
        self.quota_id = quota_id
        self.in_flight = 0
        self.most_at_once_after_refusal = 0
        self.has_refused = False

    def __call__(self, spec: Any, **kwargs: Any) -> Any:
        from langchain_core.runnables import RunnableLambda

        inner = super().__call__(spec, **kwargs)

        async def reply(messages: list[Any]) -> Any:
            self.in_flight += 1
            try:
                if self.has_refused:
                    self.most_at_once_after_refusal = max(self.most_at_once_after_refusal, self.in_flight)
                await asyncio.sleep(0.01)  # the call takes a moment, so calls can overlap
                if self.refusals > 0:
                    self.refusals -= 1
                    self.has_refused = True
                    raise google_429(self.quota_id)
                return await inner.ainvoke(messages)
            finally:
                self.in_flight -= 1

        return RunnableLambda(reply)


async def upload_scan(client: AsyncClient, pages: int) -> None:
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/documents",
        data={"category": "orders"},
        files={"file": ("Scan.pdf", make_scanned_pdf(AFFIDAVIT_LINES, pages), "application/pdf")},
    )
    assert response.status_code == 201


@pytest.fixture
def quick_waits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "READ_PAGES_RATE_LIMIT_FIRST_WAIT_SECONDS", 0.01)
    monkeypatch.setattr(config, "READ_PAGES_RATE_LIMIT_MAX_WAIT_SECONDS", 0.05)


@pytest.mark.usefixtures("quick_waits", "case")
async def test_a_per_minute_limit_is_waited_out_one_page_at_a_time(
    client: AsyncClient, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_read_pages_model(client)
    reader = LimitedReader(refusals=4)  # every page of the first batch is refused once
    monkeypatch.setattr(services, "model_factory", reader)
    await upload_scan(client, 6)
    await clean(client, "orders", "Scan.pdf")
    items = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "orders"})).json()["items"]
    assert items[0]["cleaning_status"] == "cleaned", items[0]
    assert sorted(set(reader.pages_asked)) == [2, 3, 4, 5, 6, 7]  # every page read in the end
    assert reader.most_at_once_after_refusal == 1  # after the first refusal, one page at a time


@pytest.mark.usefixtures("quick_waits", "case")
async def test_a_daily_quota_stops_at_once_and_keeps_the_pages_read(
    client: AsyncClient, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_read_pages_model(client)
    monkeypatch.setattr(config, "READ_PAGES_CONCURRENCY", 2)  # batches: 2-3, then 4-5
    reader = LimitedReader(refusals=0, quota_id=PER_DAY)
    monkeypatch.setattr(services, "model_factory", reader)
    await upload_scan(client, 4)

    original = reader.__call__

    def refuse_from_page_4(spec: Any, **kwargs: Any) -> Any:
        runnable = original(spec, **kwargs)
        from langchain_core.runnables import RunnableLambda

        async def reply(messages: list[Any]) -> Any:
            page = int(messages[-1].content[0]["text"].split()[1])
            if page >= 4:
                reader.pages_asked.append(page)
                raise google_429(PER_DAY)
            return await runnable.ainvoke(messages)

        return RunnableLambda(reply)

    monkeypatch.setattr(services, "model_factory", refuse_from_page_4)
    cleaning = await client.post(f"/api/v1/cases/{CASE_ID}/documents/orders/Scan.pdf/cleaning", json={})
    assert (await wait_job(client, cleaning.json()["id"]))["status"] == "error"
    items = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "orders"})).json()["items"]
    error = items[0]["cleaning_error"]
    assert "used up its daily Google quota" in error and "(1000 requests a day)" in error
    assert "The 2 of 4 pages read so far are kept" in error
    assert reader.pages_asked.count(4) == 1  # not waited for and retried: a daily quota won't recover

    monkeypatch.setattr(services, "model_factory", reader)  # the next day
    reader.pages_asked.clear()
    await clean(client, "orders", "Scan.pdf")
    assert sorted(reader.pages_asked) == [4, 5]  # 2 and 3 were kept


def test_rate_limit_errors_are_told_apart_and_explained() -> None:
    per_minute = google_429(PER_MINUTE, retry_delay="41s")
    per_day = google_429(PER_DAY)
    assert is_rate_limited(per_minute) and not is_rate_limited(per_day)
    assert find_retry_delay(per_minute) == 41.0
    assert not is_rate_limited(RuntimeError("Connection reset by peer"))

    code, message = describe_model_error(per_minute, "Gemini 3.5 Flash Lite", "google_genai")
    assert code == "model_rate_limited"
    assert "Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests" in message
    assert "head to" not in message  # Google's links and boilerplate left out
    code, message = describe_model_error(per_day, "Gemini 3.5 Flash Lite", "google_genai")
    assert code == "model_daily_quota" and "resets at midnight US Pacific time" in message
