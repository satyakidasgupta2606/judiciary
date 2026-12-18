"""Open Court Room streams end when the server stops, and verified tokens are reused."""

from __future__ import annotations

import asyncio
import signal

import pytest

from app import config
from app.core.token_cache import VerifiedTokenCache
from app.infra.shutdown import ending_streams_on_exit
from app.services.hearing_events import HearingHub


async def never_gone() -> bool:
    return False


async def test_close_all_ends_open_streams_quickly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "HEARING_EVENTS_CHECK_SECONDS", 0.01)
    hub = HearingHub()
    stream = hub.listen("h1", never_gone)
    assert "hello" in await anext(stream)
    hub.close_all()
    with pytest.raises(StopAsyncIteration):
        await asyncio.wait_for(anext(stream), timeout=1)
    assert hub.listener_count("h1") == 0


async def test_events_still_arrive_between_checks(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "HEARING_EVENTS_CHECK_SECONDS", 0.01)
    hub = HearingHub()
    stream = hub.listen("h1", never_gone)
    await anext(stream)
    next_frame = asyncio.ensure_future(anext(stream))
    await asyncio.sleep(0.05)  # several quiet checks pass
    hub.publish("h1", {"type": "ended"})
    assert '"ended"' in await asyncio.wait_for(next_frame, timeout=1)
    await stream.aclose()


def test_a_stop_signal_closes_streams_then_reaches_the_server() -> None:
    order: list[str] = []
    previous = signal.getsignal(signal.SIGTERM)
    signal.signal(signal.SIGTERM, lambda signum, frame: order.append("server"))
    try:
        with ending_streams_on_exit(lambda: order.append("streams")):
            signal.raise_signal(signal.SIGTERM)
        assert order == ["streams", "server"]
        signal.raise_signal(signal.SIGTERM)  # after the app stops, only the server's handler
        assert order == ["streams", "server", "server"]
    finally:
        signal.signal(signal.SIGTERM, previous)


def test_a_verified_token_is_not_verified_again_until_it_expires() -> None:
    calls: list[str] = []
    now = [1_000.0]

    def verify(token: str) -> dict[str, object]:
        calls.append(token)
        return {"uid": "u1", "exp": 1_100}

    cache = VerifiedTokenCache(verify, max_age_seconds=300, max_size=2, clock=lambda: now[0])
    assert cache("t")["uid"] == "u1"
    assert cache("t")["uid"] == "u1"
    assert calls == ["t"]
    now[0] = 1_100.0  # the token's own expiry comes before the cache's 300 seconds
    cache("t")
    assert calls == ["t", "t"]


def test_a_rejected_token_is_not_kept() -> None:
    calls: list[str] = []

    def verify(token: str) -> dict[str, object]:
        calls.append(token)
        raise ValueError("bad token")

    cache = VerifiedTokenCache(verify, max_age_seconds=300, max_size=2)
    for _ in range(2):
        with pytest.raises(ValueError):
            cache("bad")
    assert calls == ["bad", "bad"]


def test_the_cache_keeps_only_the_newest_tokens() -> None:
    calls: list[str] = []

    def verify(token: str) -> dict[str, object]:
        calls.append(token)
        return {"uid": token}

    cache = VerifiedTokenCache(verify, max_age_seconds=300, max_size=2)
    for token in ["a", "b", "c", "a"]:
        cache(token)
    assert calls == ["a", "b", "c", "a"]  # "a" was dropped when "c" came in
