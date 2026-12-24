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
from collections.abc import AsyncIterator, Callable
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
        # Live audio/video: which page (peer id) each queue belongs to, and per hearing who is on
        # audio/video now (peer id -> name, side, account, microphone and camera on or off).
        self._queue_peer: dict[asyncio.Queue[dict[str, Any]], str] = {}
        self._peers: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)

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

    def publish(self, hearing_id: str, event: dict[str, Any], to_peer: str | None = None) -> None:
        """Send an event to everyone with the hearing open, or only to the page `to_peer` (never
        blocks: a browser too slow to keep up loses events and reloads when it reconnects)."""
        for queue in list(self._listeners.get(hearing_id, ())):
            if to_peer is not None and self._queue_peer.get(queue) != to_peer:
                continue
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                logger.warning("Hearing listener fell behind", extra={"fields": {"hearing_id": hearing_id}})

    def listener_count(self, hearing_id: str) -> int:
        return len(self._listeners.get(hearing_id, ()))

    async def listen(
        self,
        hearing_id: str,
        is_gone: Any,
        peer_id: str | None = None,
        keep: Callable[[dict[str, Any]], bool] | None = None,
    ) -> AsyncIterator[str]:
        """The SSE frames for one browser: a hello, then each event, with a keep-alive comment
        when quiet (so proxies don't close the stream). Ends when `is_gone()` says it left.
        `peer_id` names the page for live audio/video: it leaves audio/video when this ends.
        With `keep`, only the events it accepts are sent (a witness sees only their cross-examination)."""
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=config.HEARING_EVENTS_QUEUE_SIZE)
        self._listeners[hearing_id].add(queue)
        if peer_id:
            self._queue_peer[queue] = peer_id
        # Who is speaking as this page joins (taken with the queue, so nothing comes twice).
        speaking_now = self.current_speaking(hearing_id)
        try:
            yield format_event({"type": "hello"})
            for event in speaking_now:  # opened mid-speech
                if keep is None or keep(event):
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
                if keep is None or keep(event):
                    yield format_event(event)
        finally:
            self._listeners[hearing_id].discard(queue)
            self._queue_peer.pop(queue, None)
            if not self._listeners[hearing_id]:
                del self._listeners[hearing_id]
            if peer_id and not self._has_listener(hearing_id, peer_id):
                self._drop_peer(hearing_id, peer_id)

    # --- Live audio/video: who is on, and the messages that connect their browsers ----------

    def _has_listener(self, hearing_id: str, peer_id: str) -> bool:
        return any(self._queue_peer.get(queue) == peer_id for queue in self._listeners.get(hearing_id, ()))

    def _drop_peer(self, hearing_id: str, peer_id: str) -> None:
        peers = self._peers.get(hearing_id, {})
        if peers.pop(peer_id, None) is not None:
            self.publish(hearing_id, {"type": "rtc_leave", "peer_id": peer_id})
        if hearing_id in self._peers and not peers:
            del self._peers[hearing_id]

    def rtc_join(self, hearing_id: str, peer: dict[str, Any]) -> list[dict[str, Any]] | None:
        """`peer` (peer_id, name, side, user_id, mic, cam) goes on audio/video; returns the others
        already on, to connect to. None: that page has no open push stream (open it first)."""
        peer_id = str(peer["peer_id"])
        if not self._has_listener(hearing_id, peer_id):
            return None
        others = [public_peer(other) for key, other in self._peers.get(hearing_id, {}).items() if key != peer_id]
        self._peers[hearing_id][peer_id] = peer
        self.publish(hearing_id, {"type": "rtc_peer", "peer": public_peer(peer)})
        return others

    def rtc_peer_count(self, hearing_id: str) -> int:
        return len(self._peers.get(hearing_id, {}))

    def rtc_owner(self, hearing_id: str, peer_id: str) -> str | None:
        """The account of the page `peer_id` on audio/video in this hearing (None: not on)."""
        peer = self._peers.get(hearing_id, {}).get(peer_id)
        return str(peer["user_id"]) if peer else None

    def rtc_update(self, hearing_id: str, peer_id: str, mic: bool, cam: bool) -> None:
        peer = self._peers.get(hearing_id, {}).get(peer_id)
        if peer is not None:
            peer |= {"mic": mic, "cam": cam}
            self.publish(hearing_id, {"type": "rtc_peer", "peer": public_peer(peer)})

    def rtc_leave(self, hearing_id: str, peer_id: str) -> None:
        self._drop_peer(hearing_id, peer_id)

    def rtc_signal(self, hearing_id: str, from_peer: str, to_peer: str, payload: dict[str, Any]) -> bool:
        """An offer, answer or network candidate from one page to another; False if `to_peer`
        isn't on audio/video in this hearing."""
        if to_peer not in self._peers.get(hearing_id, {}):
            return False
        self.publish(hearing_id, {"type": "rtc_signal", "from_peer": from_peer, **payload}, to_peer=to_peer)
        return True


def public_peer(peer: dict[str, Any]) -> dict[str, Any]:
    """What the others see of someone on audio/video (not their account)."""
    return {key: peer[key] for key in ("peer_id", "name", "side", "mic", "cam")}


def format_event(event: dict[str, Any]) -> str:
    public = {key: value for key, value in event.items() if not key.startswith("_")}
    return f"data: {json.dumps(public, default=str)}\n\n"


hearing_hub = HearingHub()
