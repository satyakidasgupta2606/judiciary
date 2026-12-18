"""Recognising provider failures, so they map to the right error code (LangChain §11.3)."""

from __future__ import annotations

import contextlib
import logging
import re
from collections.abc import Iterator
from typing import Any

import groq
import httpx
import openai
from google.genai import errors as google_errors

from app import config
from app.core.errors import AppError

logger = logging.getLogger(__name__)

PROVIDER_NAMES: dict[str, str] = {"google_genai": "Google", "openai": "OpenAI", "groq": "Groq", "cohere": "Cohere"}
MASTER_HINT = "update its Model Id in Master → Models"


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
        return (
            "The Embed model is no longer available from Google, or its Model Id is wrong — "
            f"{MASTER_HINT}. (Google says: {detail})"
        )
    if api_error.code >= 500:
        return f"Google's embedding service had an error, even after retrying. Try again later. ({detail})"
    return f"Google rejected the embedding request ({api_error.code}): {detail}"


def _shorten(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= config.ERROR_DETAIL_MAX_CHARS:
        return text
    return text[: config.ERROR_DETAIL_MAX_CHARS - 1] + "…"


def find_status(error: BaseException) -> tuple[int | None, str]:
    """The HTTP status and the provider's message behind `error` (Google, OpenAI, Groq, Cohere),
    following the chain LangChain wraps them in. (None, "") when it wasn't a provider's answer."""
    api_error = find_google_api_error(error)
    if api_error is not None:
        return api_error.code, str(api_error.message or api_error.status or "")
    current: BaseException | None = error
    for _ in range(config.ERROR_CHAIN_DEPTH):
        if current is None:
            break
        status = getattr(current, "status_code", None)
        if isinstance(status, int):
            body = getattr(current, "body", None)
            message = getattr(current, "message", None) or (body.get("message") if isinstance(body, dict) else body)
            return status, str(message or current)
        current = current.__cause__ or current.__context__
    return None, ""


def is_rate_limited(error: BaseException) -> bool:
    """The provider said "too many requests" (429) for a limit that recovers within minutes
    (not a daily quota, which only resets the next day)."""
    status, _ = find_status(error)
    if status != 429:
        return False
    api_error = find_google_api_error(error)
    return api_error is None or not _is_daily_quota(api_error)


def find_retry_delay(error: BaseException) -> float | None:
    """How long Google asks to wait before trying again (its RetryInfo, e.g. "41s"), if it says."""
    api_error = find_google_api_error(error)
    if api_error is None:
        return None
    details = api_error.details if isinstance(api_error.details, dict) else {}
    body = details.get("error", details)
    for item in body.get("details") or []:
        if isinstance(item, dict) and "RetryInfo" in str(item.get("@type", "")):
            match = re.fullmatch(r"\s*([\d.]+)s\s*", str(item.get("retryDelay", "")))
            if match:
                return float(match.group(1))
    match = re.search(r"retry in ([\d.]+)s", str(api_error.message or ""))
    return float(match.group(1)) if match else None


def describe_model_error(error: BaseException, label: str, provider: str) -> tuple[str, str]:
    """(code, message) for a model call that failed: which model, what went wrong, and what to
    do, e.g. a model the provider has retired. Never includes a key."""
    name = PROVIDER_NAMES.get(provider, provider)
    if is_provider_unreachable(error):
        return "model_unavailable", f"{label} didn't respond ({name} timed out or the connection failed). Try again."
    status, message = find_status(error)
    detail = _shorten(message)
    said = f" ({name} says: {detail})" if detail else ""
    if status == 404:
        return (
            "model_retired",
            f"{label} is no longer available from {name}, or its Model Id is wrong — {MASTER_HINT}.{said}",
        )
    if status in (401, 403):
        key = config.PROVIDER_KEY_SETTINGS.get(provider, "its API key")
        return "model_key_refused", f"{name} refused {key} for {label}: check the key on the server.{said}"
    if status == 429:
        api_error = find_google_api_error(error)
        if api_error is not None and _is_daily_quota(api_error):
            limit = next((v.get("quotaValue") for v in _quota_violations(api_error) if v.get("quotaValue")), None)
            limit_text = f" ({limit} requests a day)" if limit else ""
            return (
                "model_daily_quota",
                f"{label} has used up its daily Google quota for this API key's project{limit_text}. It resets "
                "at midnight US Pacific time (1:30 pm in India; 12:30 pm in summer); or turn on billing for the "
                f"project in Google AI Studio, or choose another model. ({_quota_detail(api_error)})",
            )
        if api_error is not None:
            said = f" ({_quota_detail(api_error)})"
        return (
            "model_rate_limited",
            f"{label} is over its {name} rate limit or quota. Wait a minute and try again, or raise the limit.{said}",
        )
    if status is not None and status >= 500:
        return "model_unavailable", f"{name} had an error with {label}. Try again later.{said}"
    if status is not None:
        return (
            "model_rejected_request",
            f"{name} rejected the request to {label} ({status}): check its settings under Master "
            f"(Model Id, Thinking Levels).{said}",
        )
    return "model_failed", f"{label} failed ({type(error).__name__}). The server log has the details."


@contextlib.contextmanager
def reporting_model_errors(label: str, provider: str) -> Iterator[None]:
    """Turns a failed model call into a 502 that names the model and the reason (our own
    AppErrors pass through). The full error goes to the server log."""
    try:
        yield
    except AppError:
        raise
    except Exception as error:
        code, message = describe_model_error(error, label, provider)
        logger.warning("Model call failed", extra={"fields": {"model": label, "code": code}}, exc_info=True)
        raise AppError(502, code, message) from error
