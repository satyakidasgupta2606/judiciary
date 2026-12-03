"""Recognising provider failures, so they map to the right error code (LangChain §11.3)."""

from __future__ import annotations

import re
from typing import Any

import groq
import httpx
import openai
from google.genai import errors as google_errors

from app import config


def is_provider_unreachable(error: BaseException) -> bool:
    """True when a model provider timed out or the connection to it failed (an upstream failure).

    OpenAI and Groq raise `APIConnectionError` (timeouts included); Gemini's client raises
    httpx transport errors.
    """
    return isinstance(
        error,
        (TimeoutError, ConnectionError, httpx.TransportError, openai.APIConnectionError, groq.APIConnectionError),
    )


def find_google_api_error(error: BaseException) -> google_errors.APIError | None:
    """The Gemini API error behind `error`, if any (LangChain wraps it in GoogleGenerativeAIError)."""
    current: BaseException | None = error
    for _ in range(config.ERROR_CHAIN_DEPTH):
        if current is None:
            return None
        if isinstance(current, google_errors.APIError):
            return current
        current = current.__cause__ or current.__context__
    return None


def is_retryable_embedding_error(error: BaseException) -> bool:
    """Busy or briefly failing: rate limit (429), server errors (5xx), timeouts, dropped connections."""
    if is_provider_unreachable(error):
        return True
    api_error = find_google_api_error(error)
    if api_error is None:
        return False
    if api_error.code == 429:
        return not _is_daily_quota(api_error)  # a daily quota won't recover in seconds
    return api_error.code >= 500


def _quota_violations(api_error: google_errors.APIError) -> list[dict[str, Any]]:
    """Google's QuotaFailure details: which quota was exceeded (quotaId, quotaValue)."""
    details = api_error.details if isinstance(api_error.details, dict) else {}
    body = details.get("error", details)
    violations: list[dict[str, Any]] = []
    for item in body.get("details") or []:
        if isinstance(item, dict) and "QuotaFailure" in str(item.get("@type", "")):
            violations += [v for v in item.get("violations") or [] if isinstance(v, dict)]
    return violations


def _is_daily_quota(api_error: google_errors.APIError) -> bool:
    return any("PerDay" in str(violation.get("quotaId", "")) for violation in _quota_violations(api_error))


def _quota_detail(api_error: google_errors.APIError) -> str:
    """The line naming the exceeded quota, without Google's links and boilerplate."""
    message = str(api_error.message or "")
    match = re.search(r"Quota exceeded for metric:[^\n]*", message)
    if match:
        return _shorten(match.group(0))
    violation = next(iter(_quota_violations(api_error)), None)
    return _shorten(str(violation.get("quotaId", ""))) if violation else _shorten(message)


def describe_embedding_error(error: BaseException) -> str:
    """A reason the user can act on, shown under 'Embedding failed'. Never includes the key."""
    if is_provider_unreachable(error):
        return "Couldn't reach Google's embedding service (timed out or connection failed). Try again."
    api_error = find_google_api_error(error)
    if api_error is None:
        return f"Embedding failed ({type(error).__name__}). The server log has the details."
    detail = _shorten(str(api_error.message or api_error.status or ""))
    if api_error.code == 429:
        if _is_daily_quota(api_error):
            limit = next((v.get("quotaValue") for v in _quota_violations(api_error) if v.get("quotaValue")), None)
            limit_text = f" ({limit} requests a day)" if limit else ""
            return (
                f"Google's daily embedding limit for this API key's project is used up{limit_text}. It resets at "
                "midnight US Pacific time (1:30 pm in India; 12:30 pm in summer), or turn on billing for the "
                f"project in Google AI Studio to raise it. ({_quota_detail(api_error)})"
            )
        return (
            "Google's per-minute embedding limit was reached, even after retrying. Wait a minute and try "
            f"again, or raise the limit in Google AI Studio. ({_quota_detail(api_error)})"
        )
    if api_error.code in (401, 403) or "API_KEY" in str(api_error.details) or "API key" in detail:
        return f"Google refused GOOGLE_API_KEY: check the key and that the Gemini API is enabled. ({detail})"
    if api_error.code == 404:
        return f"Google doesn't offer the Embed model chosen under Master to this key: check its model name. ({detail})"
    if api_error.code >= 500:
        return f"Google's embedding service had an error, even after retrying. Try again later. ({detail})"
    return f"Google rejected the embedding request ({api_error.code}): {detail}"


def _shorten(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= config.ERROR_DETAIL_MAX_CHARS:
        return text
    return text[: config.ERROR_DETAIL_MAX_CHARS - 1] + "…"
