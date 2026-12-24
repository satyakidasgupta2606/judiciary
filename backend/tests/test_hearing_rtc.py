# ruff: noqa: F811  (the Court Room fixtures, imported for these tests)
"""Live audio/video in a hearing: going on, connection messages passed only to the page they are
for, microphone/camera state, leaving; and advocates' photos (Master -> Advocates) for the AI
advocate's picture."""

from __future__ import annotations

import asyncio
import json
import struct
import zlib
from collections.abc import AsyncIterator
from typing import Any

from httpx import AsyncClient

from app.services.hearing_events import hearing_hub
from tests.test_court_room import bench, fresh_join_limits, hearing_link, signed_in  # noqa: F401

P1 = "aaaaaaaa-1111-4111-8111-111111111111"
P2 = "bbbbbbbb-2222-4222-8222-222222222222"


def tiny_png() -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00"))
        + (chunk(b"IEND", b""))
    )


async def never_gone() -> bool:
    return False


async def next_of(stream: AsyncIterator[str], kind: str) -> dict[str, Any]:
    while True:
        event = json.loads((await asyncio.wait_for(anext(stream), 2)).removeprefix("data: "))
        if event["type"] == kind:
            return dict(event)


async def test_pages_go_on_audio_video_and_pass_messages_only_to_each_other(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    hearing_id, token = hearing_link
    async with signed_in(client, "a1", "a@bar.in") as advocate_a, signed_in(client, "b1", "b@bar.in") as advocate_b:
        config = (await advocate_a.get(f"/api/v1/join/{token}/rtc")).json()
        assert config["ice_servers"][0]["urls"][0].startswith("stun:")
        assert config["max_peers"] == 12

        # A page must have its push stream open (with its peer id) before going on.
        refused = await advocate_a.post(f"/api/v1/join/{token}/rtc/peers", json={"peer_id": P1})
        assert refused.status_code == 409 and refused.json()["code"] == "no_push_stream"

        stream_a = hearing_hub.listen(hearing_id, never_gone, P1)
        await anext(stream_a)  # hello
        stream_b = hearing_hub.listen(hearing_id, never_gone, P2)
        await anext(stream_b)
        first = await advocate_a.post(f"/api/v1/join/{token}/rtc/peers", json={"peer_id": P1, "cam": False})
        assert first.status_code == 200 and first.json()["peers"] == []
        second = await advocate_b.post(f"/api/v1/join/{token}/rtc/peers", json={"peer_id": P2})
        assert second.json()["peers"] == [
            {"peer_id": P1, "name": "Mr. A", "side": "petitioner", "mic": True, "cam": False}
        ]
        joined = await next_of(stream_a, "rtc_peer")
        assert joined["peer"]["peer_id"] == P1  # A sees itself go on…
        joined = await next_of(stream_a, "rtc_peer")
        assert joined["peer"] == {"peer_id": P2, "name": "Mr. B", "side": "respondent", "mic": True, "cam": True}

        # B offers to A: only A's page gets it.
        offer = {"from_peer": P2, "to_peer": P1, "description": {"type": "offer", "sdp": "v=0"}}
        assert (await advocate_b.post(f"/api/v1/join/{token}/rtc/signal", json=offer)).status_code == 204
        signal = await next_of(stream_a, "rtc_signal")
        assert signal["from_peer"] == P2 and signal["description"]["type"] == "offer"
        hearing_hub.publish(hearing_id, {"type": "marker"})
        assert (await next_of(stream_b, "marker"))["type"] == "marker"  # nothing for B before it

        # Nobody may speak for someone else's page.
        forged = await advocate_a.post(f"/api/v1/join/{token}/rtc/signal", json=offer)
        assert forged.status_code == 403 and forged.json()["code"] == "not_your_page"

        # Microphone off: everyone sees it.
        muted = await advocate_b.put(f"/api/v1/join/{token}/rtc/peers/{P2}", json={"mic": False, "cam": True})
        assert muted.status_code == 204
        assert (await next_of(stream_a, "rtc_peer"))["peer"]["mic"] is False

        # B's page closes: B leaves audio/video, and A is told.
        await stream_b.aclose()
        assert (await next_of(stream_a, "rtc_leave"))["peer_id"] == P2
        gone = await advocate_a.post(
            f"/api/v1/join/{token}/rtc/signal",
            json={"from_peer": P1, "to_peer": P2, "candidate": {"candidate": "x", "sdpMid": "0"}},
        )
        assert gone.status_code == 404 and gone.json()["code"] == "peer_gone"
        assert (await advocate_a.delete(f"/api/v1/join/{token}/rtc/peers/{P1}")).status_code == 204
        assert (await next_of(stream_a, "rtc_leave"))["peer_id"] == P1
        await stream_a.aclose()


async def test_an_advocates_photo_is_set_in_master_and_shown_in_their_hearing(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    _, token = hearing_link
    lawyers = {item["name"]: item for item in (await client.get("/api/v1/lawyers")).json()}
    lawyer_id = lawyers["Mr. A"]["id"]
    assert lawyers["Mr. A"]["has_photo"] is False
    path = f"/api/v1/lawyers/{lawyer_id}/photo"
    wrong = await client.put(path, files={"photo": ("a.png", b"not an image", "image/png")})
    assert wrong.status_code == 415
    saved = await client.put(path, files={"photo": ("a.png", tiny_png(), "image/png")})
    assert saved.status_code == 200 and saved.json()["has_photo"] is True
    assert (await client.get(path)).content == tiny_png()

    async with signed_in(client, "b1", "b@bar.in") as other_side:
        info = (await other_side.get(f"/api/v1/join/{token}")).json()
        assert info["advocate_photos"] == {"Mr. A": lawyer_id}
        photo = await other_side.get(f"/api/v1/join/{token}/photos/{lawyer_id}")
        assert photo.status_code == 200 and photo.headers["content-type"] == "image/png"
        stranger = await other_side.get(f"/api/v1/join/{token}/photos/someone-else")
        assert stranger.status_code == 404

    removed = await client.delete(path)
    assert removed.json()["has_photo"] is False


async def test_a_judges_photo_is_shown_beside_their_name_in_the_hearing(
    client: AsyncClient, hearing_link: tuple[str, str], bench: dict[str, str]
) -> None:
    hearing_id, token = hearing_link
    other_id = bench["other"]  # Joymalya Bagchi, on the bench
    saved = await client.put(f"/api/v1/judges/{other_id}/photo", files={"photo": ("j.png", tiny_png(), "image/png")})
    assert saved.status_code == 200, saved.text

    async with signed_in(client, "a1", "a@bar.in") as advocate:
        info = (await advocate.get(f"/api/v1/join/{token}")).json()
        assert info["judge_photos"] == {"Joymalya Bagchi": other_id}  # Surya Kant has none
        photo = await advocate.get(f"/api/v1/join/{token}/judge-photos/{other_id}")
        assert photo.status_code == 200 and photo.content == tiny_png()
        # Never kept by the browser: a photo changed (or adjusted) in Master shows at once.
        assert photo.headers["cache-control"] == "private, no-store"
        assert (await advocate.get(f"/api/v1/join/{token}/judge-photos/{bench['me']}")).status_code == 404
    # The Lead Judge's window has them too.
    lead = (await client.get(f"/api/v1/court-room/hearings/{hearing_id}")).json()
    assert lead["judge_photos"] == {"Joymalya Bagchi": other_id}
