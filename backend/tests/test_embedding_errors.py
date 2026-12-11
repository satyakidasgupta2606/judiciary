"""Why embedding failed, in words the user can act on; retries while Google is busy."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from google.genai import errors as google_errors
from langchain_google_genai._common import GoogleGenerativeAIError

from app import config
from app.core.errors import AppError
from app.llm.errors import describe_embedding_error, is_retryable_embedding_error
from app.rag.embeddings import GeminiEmbedder


def _google_error(code: int, message: str, status: str, reason: str = "") -> GoogleGenerativeAIError:
    """As LangChain raises it: GoogleGenerativeAIError wrapping the Gemini API error."""
    details = [{"reason": reason}] if reason else []
    api_error_class = google_errors.ServerError if code >= 500 else google_errors.ClientError
    cause = api_error_class(code, {"error": {"code": code, "message": message, "status": status, "details": details}})
    try:
        raise GoogleGenerativeAIError(f"Error embedding content: {cause}") from cause
    except GoogleGenerativeAIError as error:
        return error


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (
            _google_error(
                400, "API key not valid. Please pass a valid API key.", "INVALID_ARGUMENT", "API_KEY_INVALID"
            ),
            "Google refused GOOGLE_API_KEY",
        ),
        (_google_error(403, "Permission denied.", "PERMISSION_DENIED"), "Google refused GOOGLE_API_KEY"),
        (_google_error(429, "Resource has been exhausted.", "RESOURCE_EXHAUSTED"), "per-minute embedding limit"),
        (
            _google_error(404, "models/x is not found.", "NOT_FOUND"),
            "no longer available from Google, or its Model Id is wrong",
        ),
        (_google_error(503, "The model is overloaded.", "UNAVAILABLE"), "had an error, even after retrying"),
        (_google_error(400, "Request payload size exceeds the limit.", "INVALID_ARGUMENT"), "rejected the embedding"),
        (httpx.ConnectTimeout("timed out"), "Couldn't reach Google"),
        (RuntimeError("boom"), "Embedding failed (RuntimeError)"),
    ],
)
def test_describe_embedding_error_gives_a_reason(error: Exception, expected: str) -> None:
    assert expected in describe_embedding_error(error)


def _daily_quota_error() -> GoogleGenerativeAIError:
    """Google's free-tier daily limit, as the Gemini API returns it."""
    body = {
        "error": {
            "code": 429,
            "message": (
                "You exceeded your current quota, please check your plan and billing details. For more "
                "information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. \n"
                "* Quota exceeded for metric: generativelanguage.googleapis.com/embed_content_free_tier_requests, "
                "limit: 1000, model: gemini-embedding-1.0\nPlease retry in 34.5s."
            ),
            "status": "RESOURCE_EXHAUSTED",
            "details": [
                {
                    "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                    "violations": [
                        {
                            "quotaMetric": "generativelanguage.googleapis.com/embed_content_free_tier_requests",
                            "quotaId": "EmbedContentRequestsPerDayPerProjectPerModel-FreeTier",
                            "quotaValue": "1000",
                        }
                    ],
                },
                {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "34s"},
            ],
        }
    }
    cause = google_errors.ClientError(429, body)
    try:
        raise GoogleGenerativeAIError(f"Error embedding content: {cause}") from cause
    except GoogleGenerativeAIError as error:
        return error


def test_daily_quota_says_when_it_resets_names_the_limit_and_is_not_retried() -> None:
    error = _daily_quota_error()
    message = describe_embedding_error(error)
    assert "daily embedding limit" in message and "(1000 requests a day)" in message
    assert "midnight US Pacific time" in message
    assert "embed_content_free_tier_requests, limit: 1000" in message
    assert "head to:" not in message  # Google's boilerplate and links are dropped
    assert not is_retryable_embedding_error(error)


def test_describe_embedding_error_keeps_google_message_short() -> None:
    message = describe_embedding_error(_google_error(400, "x" * 1000, "INVALID_ARGUMENT"))
    assert len(message) < config.ERROR_DETAIL_MAX_CHARS + 100


def test_only_busy_or_failing_service_errors_are_retried() -> None:
    assert is_retryable_embedding_error(_google_error(429, "busy", "RESOURCE_EXHAUSTED"))
    assert is_retryable_embedding_error(_google_error(503, "overloaded", "UNAVAILABLE"))
    assert is_retryable_embedding_error(httpx.ReadTimeout("slow"))
    assert not is_retryable_embedding_error(_google_error(400, "API key not valid", "INVALID_ARGUMENT"))
    assert not is_retryable_embedding_error(_google_error(404, "not found", "NOT_FOUND"))


class _FlakyClient:
    """Fails with `errors` first, then embeds; records each batch it was sent."""

    def __init__(self, errors: list[Exception]) -> None:
        self.errors = errors
        self.batches: list[int] = []

    async def aembed_documents(self, texts: list[str]) -> list[list[float]]:
        if self.errors:
            raise self.errors.pop(0)
        self.batches.append(len(texts))
        return [[1.0, 0.0] for _ in texts]


def _embedder_with(client: _FlakyClient, monkeypatch: pytest.MonkeyPatch) -> GeminiEmbedder:
    monkeypatch.setattr(config, "EMBED_RETRY_FIRST_WAIT_SECONDS", 0.0)
    monkeypatch.setattr(config, "EMBED_BATCH_SIZE", 2)
    embedder = GeminiEmbedder("gemini-embedding-2")
    embedder._clients[None] = client  # type: ignore[assignment]
    return embedder


async def test_embedding_retries_when_busy_and_sends_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    client = _FlakyClient([_google_error(429, "busy", "RESOURCE_EXHAUSTED")] * 2)
    vectors = await _embedder_with(client, monkeypatch).embed_documents(["a", "b", "c", "d", "e"])
    assert vectors.shape == (5, 2) and client.batches == [2, 2, 1]


async def test_embedding_gives_up_after_the_last_try(monkeypatch: pytest.MonkeyPatch) -> None:
    errors: list[Any] = [_google_error(429, "busy", "RESOURCE_EXHAUSTED")] * config.EMBED_RETRY_ATTEMPTS
    with pytest.raises(AppError) as raised:  # the reason, for the user: still over the limit
        await _embedder_with(_FlakyClient(errors), monkeypatch).embed_documents(["a"])
    assert isinstance(raised.value.__cause__, GoogleGenerativeAIError)
    assert "per-minute embedding limit" in raised.value.detail["message"]


async def test_embedding_does_not_retry_a_refused_key(monkeypatch: pytest.MonkeyPatch) -> None:
    client = _FlakyClient(
        [_google_error(400, "API key not valid", "INVALID_ARGUMENT", "API_KEY_INVALID"), RuntimeError("not reached")]
    )
    with pytest.raises(AppError, match="502"):
        await _embedder_with(client, monkeypatch).embed_documents(["a"])
    assert len(client.errors) == 1  # the second error was never raised: no retry
