"""A failed model call says which model failed and why, e.g. one the provider has retired."""

from __future__ import annotations

from typing import Any

import httpx
import openai
import pytest
from google.genai import errors as google_errors
from httpx import AsyncClient
from langchain_core.runnables import RunnableLambda

from app.core.errors import AppError
from app.llm.errors import describe_model_error, reporting_model_errors
from app.llm.models import ModelSpec
from app.rag.rerank import LlmReranker
from app.rag.vector_store import Hit
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn, parse_events

RETIRED = (
    "This model models/gemini-2.5-flash-lite is no longer available to new users. "
    "Please update your code to use models/gemini-3.5-flash-lite."
)


def google_error(code: int, message: str, status: str) -> Exception:
    """As LangChain raises it: its own error wrapping the Gemini API error."""
    cause = google_errors.ClientError(code, {"error": {"code": code, "message": message, "status": status}})
    try:
        raise RuntimeError("Error calling model 'gemini-2.5-flash-lite' (NOT_FOUND)") from cause
    except RuntimeError as error:
        return error


def openai_error(status: int, message: str) -> Exception:
    response = httpx.Response(status, request=httpx.Request("POST", "https://api.openai.com/v1/chat"))
    error_class = {404: openai.NotFoundError, 401: openai.AuthenticationError, 429: openai.RateLimitError}[status]
    return error_class(message, response=response, body={"message": message})


@pytest.mark.parametrize(
    ("error", "provider", "code", "expected"),
    [
        (
            google_error(404, RETIRED, "NOT_FOUND"),
            "google_genai",
            "model_retired",
            "Gemini 2.5 Flash Lite is no longer available from Google, or its Model Id is wrong — "
            "update its Model Id in Master → Models. (Google says: This model models/gemini-2.5-flash-lite",
        ),
        (openai_error(404, "The model `gpt-4.1` does not exist"), "openai", "model_retired", "from OpenAI"),
        (openai_error(401, "Incorrect API key"), "openai", "model_key_refused", "OpenAI refused OPENAI_API_KEY"),
        (openai_error(429, "Rate limit"), "openai", "model_rate_limited", "over its OpenAI rate limit"),
        (
            google_error(400, "Thinking level not supported", "INVALID_ARGUMENT"),
            "google_genai",
            "model_rejected_request",
            "Google rejected the request to Gemini 2.5 Flash Lite (400): check its settings under Master",
        ),
        (google_error(503, "overloaded", "UNAVAILABLE"), "google_genai", "model_unavailable", "Google had an error"),
        (TimeoutError(), "google_genai", "model_unavailable", "didn't respond"),
        (ValueError("bug"), "google_genai", "model_failed", "failed (ValueError)"),
    ],
)
def test_each_failure_names_the_model_and_what_to_do(error: Exception, provider: str, code: str, expected: str) -> None:
    got_code, message = describe_model_error(error, "Gemini 2.5 Flash Lite", provider)
    assert got_code == code and expected in message, message
    if code == "model_retired" and provider == "google_genai":
        assert "gemini-3.5-flash-lite" in message  # Google's own hint is kept


def test_reporting_model_errors_raises_a_502_and_lets_our_errors_through() -> None:
    with pytest.raises(AppError) as raised, reporting_model_errors("GPT-4.1", "openai"):
        raise openai_error(404, "gone")
    assert raised.value.status_code == 502 and raised.value.detail["code"] == "model_retired"
    with pytest.raises(AppError) as ours, reporting_model_errors("GPT-4.1", "openai"):
        raise AppError(422, "mine", "Mine.")
    assert ours.value.detail["code"] == "mine"


async def test_a_retired_rank_model_says_so_and_keeps_search_order() -> None:
    def factory(spec: Any, **_: Any) -> Any:
        class Model:
            def with_structured_output(self, *_: Any, **__: Any) -> Any:
                def fail(_: Any) -> Any:
                    raise google_error(404, RETIRED, "NOT_FOUND")

                return RunnableLambda(fail)

        return Model()

    spec = ModelSpec("lite-rank", "Gemini 2.5 Flash Lite", "gemini-2.5-flash-lite", "google_genai", model_type="rerank")
    hits = [Hit("orders", f"{n}.pdf", f"d{n}", f"passage {n}", 0.5) for n in range(3)]
    result = await LlmReranker(spec, factory).rerank("question", hits, 2)
    assert [hit.filename for hit in result.hits] == ["0.pdf", "1.pdf"]
    assert result.warning is not None and result.warning.startswith(
        "Ranking failed: Gemini 2.5 Flash Lite is no longer available from Google"
    )
    assert result.warning.endswith("Passages were kept in search order.")


async def test_the_answer_and_its_passages_say_why(client: AsyncClient, case: dict[str, Any], services: Any) -> None:
    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    services.reranker_factory.should_fail = True
    services.reranker_factory.fail_reason = "Gemini 2.5 Flash Lite is no longer available from Google."
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/turns/stream",
        json=build_turn(chunk_count=4, rerank_model_id="gemini-2.5-flash-lite-rank"),
    )
    events = parse_events(response.text)
    sources = next(event for event in events if event["type"] == "sources")
    assert any("no longer available from Google" in warning for warning in sources["warnings"])
    passages = (await client.get(f"/api/v1/cases/{CASE_ID}/turns/{events[-1]['turn']['id']}/passages")).json()
    assert passages["rank_warning"].startswith("Ranking failed: Gemini 2.5 Flash Lite is no longer available")

    # A chat model that fails mid-answer: the error names it and the fix.
    services.model_factory.error = google_error(404, RETIRED, "NOT_FOUND")
    response = await client.post(f"/api/v1/cases/{CASE_ID}/turns/stream", json=build_turn(chunk_count=4))
    error = parse_events(response.text)[-1]
    assert error["type"] == "error" and error["code"] == "model_retired"
    assert error["message"].startswith("Gemini 2.5 Flash Lite is no longer available from Google")
