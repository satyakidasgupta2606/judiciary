"""Push for Court Room hearings: whatever changes in a hearing (a message asked or answered, an
argument recorded, someone joining, the hearing ending) is sent at once to everyone who has it
open, over one Server-Sent Events stream each, instead of every browser asking the server (and
the server reading Firestore) every few seconds.

The hub lives in the API process's memory: every browser of a hearing must reach the same
process (one Cloud Run instance; see README). A browser that loses its stream reconnects and
reloads the hearing once, so nothing is missed."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import defaultdict
from collections.abc import AsyncIterator
from typing import Any

from app import config

logger = logging.getLogger(__name__)


class HearingHub:
    """Per hearing, the queues of the browsers listening to it."""

    def __init__(self) -> None:
        self._listeners: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._is_closing = False
        # Per hearing, who is dictating an argument now and their words so far (by name), so a
        # page opened mid-speech sees them too. Memory only: nothing is stored.
        self._speaking: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)

    def set_speaking(self, hearing_id: str, name: str, event: dict[str, Any] | None) -> None:
        """Remember (or, with None, forget) `name`'s live words, and push the event."""
        if event is None:
            speakers = self._speaking.get(hearing_id, {})
            if name not in speakers:
                return  # wasn't speaking (typed the argument): nothing to end
            del speakers[name]
            if not speakers:
                del self._speaking[hearing_id]
            self.publish(hearing_id, {"type": "speaking", "name": name, "side": None, "text": None, "at": None})
            return
        self._speaking[hearing_id][name] = event
        self.publish(hearing_id, event)

    def current_speaking(self, hearing_id: str) -> list[dict[str, Any]]:
        """The live words still fresh (updated within SPEAKING_STALE_SECONDS)."""
        cutoff = time.monotonic() - config.SPEAKING_STALE_SECONDS
        fresh = {name: event for name, event in self._speaking.get(hearing_id, {}).items() if event["_t"] >= cutoff}
        if hearing_id in self._speaking:
            self._speaking[hearing_id] = fresh
        return list(fresh.values())

    def close_all(self) -> None:
        """The server is stopping (Ctrl+C, or --reload after a code change): end every stream
        within a second, so the server doesn't wait for them. Browsers reconnect by themselves.
        Only sets a flag: it is called from a signal handler."""
        self._is_closing = True

    def publish(self, hearing_id: str, event: dict[str, Any]) -> None:
        """Send an event to everyone with the hearing open (never blocks: a browser too slow to
        keep up loses events and reloads when it reconnects)."""
        for queue in list(self._listeners.get(hearing_id, ())):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                logger.warning("Hearing listener fell behind", extra={"fields": {"hearing_id": hearing_id}})

    def listener_count(self, hearing_id: str) -> int:
        return len(self._listeners.get(hearing_id, ()))

    async def listen(self, hearing_id: str, is_gone: Any) -> AsyncIterator[str]:
        """The SSE frames for one browser: a hello, then each event, with a keep-alive comment
        when quiet (so proxies don't close the stream). Ends when `is_gone()` says it left."""
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=config.HEARING_EVENTS_QUEUE_SIZE)
        self._listeners[hearing_id].add(queue)
        # Who is speaking as this page joins (taken with the queue, so nothing comes twice).
        speaking_now = self.current_speaking(hearing_id)
        try:
            yield format_event({"type": "hello"})
            for event in speaking_now:  # opened mid-speech
                yield format_event(event)
            quiet_seconds = 0.0
            while not self._is_closing:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=config.HEARING_EVENTS_CHECK_SECONDS)
                except TimeoutError:
                    quiet_seconds += config.HEARING_EVENTS_CHECK_SECONDS
                    if quiet_seconds < config.HEARING_EVENTS_KEEPALIVE_SECONDS:
                        continue
                    quiet_seconds = 0.0
                    if await is_gone():
                        return
                    yield ": keep-alive\n\n"
                    continue
                quiet_seconds = 0.0
                yield format_event(event)
        finally:
            self._listeners[hearing_id].discard(queue)
            if not self._listeners[hearing_id]:
                del self._listeners[hearing_id]


def format_event(event: dict[str, Any]) -> str:
    public = {key: value for key, value in event.items() if not key.startswith("_")}
    return f"data: {json.dumps(public, default=str)}\n\n"


hearing_hub = HearingHub()
