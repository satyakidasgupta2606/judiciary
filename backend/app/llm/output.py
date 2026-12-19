"""Helpers for reading model output: text, usage, and cut-off detection."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from langchain_core.messages import BaseMessage

from app import config


def get_message_text(message: BaseMessage | Any) -> str:
    """Visible text of a message or chunk. Some providers return a list of content
    blocks (text, reasoning, signatures); only text blocks are user-visible."""
    content = getattr(message, "content", message)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and block.get("type", "text") == "text":
                parts.append(str(block.get("text", "")))
        return "".join(parts)
    return ""


def has_hit_output_limit(message: BaseMessage | Any) -> bool:
    """True if the provider stopped because of the output cap (each signals it differently)."""
    meta = getattr(message, "response_metadata", None) or {}
    reasons = [meta.get(k) for k in ("finish_reason", "stop_reason", "done_reason")]
    reasons.append((meta.get("incomplete_details") or {}).get("reason"))
    return any(str(r or "").lower().rsplit(".", 1)[-1] in config.OUTPUT_LIMIT_REASONS for r in reasons)


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0  # includes thinking tokens, as providers bill them
    is_estimated: bool = False
    thinking_tokens: int = 0  # the part of output_tokens spent thinking (reasoning models)
    cached_tokens: int = 0  # the part of input_tokens the provider read from its prompt cache
    # Live Voice: the parts of input_tokens / output_tokens that were sound or pictures (priced
    # apart from text); the rest is text.
    input_audio_tokens: int = 0
    input_video_tokens: int = 0
    output_audio_tokens: int = 0

    def __add__(self, other: Usage) -> Usage:
        return Usage(
            self.input_tokens + other.input_tokens,
            self.output_tokens + other.output_tokens,
            self.is_estimated or other.is_estimated,
            self.thinking_tokens + other.thinking_tokens,
            self.cached_tokens + other.cached_tokens,
            self.input_audio_tokens + other.input_audio_tokens,
            self.input_video_tokens + other.input_video_tokens,
            self.output_audio_tokens + other.output_audio_tokens,
        )


def estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)  # ~4 chars/token; only when the provider sends no usage


def get_usage(message: BaseMessage | Any, *, prompt_chars: int) -> Usage:
    meta = getattr(message, "usage_metadata", None)
    if meta:
        details = meta.get("output_token_details") or {}
        input_details = meta.get("input_token_details") or {}
        return Usage(
            int(meta.get("input_tokens", 0)),
            int(meta.get("output_tokens", 0)),
            False,
            int(details.get("reasoning", 0) or 0),
            int(input_details.get("cache_read", 0) or 0),
        )
    return Usage(max(1, prompt_chars // 4), estimate_tokens(get_message_text(message)), True)
