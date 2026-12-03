"""Server-sent events: one JSON object per `data:` frame, plus heartbeats."""

from __future__ import annotations

import asyncio
import contextlib
import json
from collections.abc import AsyncIterator
from typing import Any

from app import config


def format_sse(event: dict[str, Any]) -> str:
    # JSON-encoded, so newlines inside the text cannot break the frame.
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


async def add_heartbeats(source: AsyncIterator[str], interval: float) -> AsyncIterator[str]:
    """Forward frames from `source`, sending a comment line whenever it is silent
    for `interval` seconds (retrieval, slow first token) so proxies keep the
    connection open."""
    queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=64)

    async def pump() -> None:
        try:
            async for frame in source:
                await queue.put(frame)
        finally:
            await queue.put(None)

    task = asyncio.create_task(pump())
    try:
        while True:
            try:
                frame = await asyncio.wait_for(queue.get(), timeout=interval)
            except TimeoutError:
                yield config.SSE_HEARTBEAT_FRAME
                continue
            if frame is None:
                break
            yield frame
        await task  # surface exceptions from the source
    finally:
        if not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        aclose = getattr(source, "aclose", None)
        if aclose is not None:
            with contextlib.suppress(Exception):
                await aclose()
