# ruff: noqa: F811  (the Court Room fixtures, imported for these tests)
"""The AI advocate's voice: a Live Voice model (gemini-live-1) reads AI arguments and AI answers
aloud, pushed to everyone in the hearing, charged to the Lead Judge and kept as the recording."""

from __future__ import annotations

import asyncio
import base64
import json
from typing import Any

from httpx import AsyncClient

from app.llm.output import Usage
from app.services.advocate_voice import split_ready, to_spoken_text, wait_for_voices
from app.services.billing import compute_cost_micro_usd
from tests.test_court_room import bench, fresh_join_limits, hearing_link, signed_in  # noqa: F401
from tests.test_speech import _calls, model_body

LIVE_PRICES = {
    "input_usd_per_million_tokens": 0.75,
    "input_audio_usd_per_million_tokens": 3.0,
    "input_video_usd_per_million_tokens": 1.0,
    "output_usd_per_million_tokens": 4.5,
    "output_audio_usd_per_million_tokens": 12.0,
    "input_token_limit": 131_072,
    "output_token_limit": 65_536,
    "effective_date": "2026-12-16",
}


def live_voice_body(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"label": "Gemini Live 1", "pricing": [LIVE_PRICES], **overrides}
    return model_body("live_voice", "google_genai:gemini-live-1", **body)


def test_citations_are_not_read_aloud_and_text_is_read_a_few_sentences_at_a_time() -> None:
    assert to_spoken_text("Section 21 applies [1]. Rule 21A too [2, 14] and [23–26].") == (
        "Section 21 applies. Rule 21A too and."
    )
    text = "First sentence here. Second one follows. Third is still being writ"
    assert split_ready(text, 0, 200) == 0  # not enough yet
    end = split_ready(text, 0, 20)
    assert text[:end] == "First sentence here. Second one follows. "


async def test_a_live_voice_model_must_be_google(client: AsyncClient) -> None:
    refused = await client.post(
        "/api/v1/models",
        json=model_body("live_voice", "openai:gpt-realtime", label="Realtime", pricing=[LIVE_PRICES]),
    )
    assert refused.status_code == 422 and refused.json()["code"] == "live_voice_provider_not_supported"


async def test_the_ai_argument_is_read_aloud_to_everyone_charged_and_kept(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    from app.services.hearing_events import hearing_hub

    hearing_id, token = hearing_link
    added = await client.post("/api/v1/models", json=live_voice_body())
    assert added.status_code == 201, added.text
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    services.model_factory.reply = "My Lords, the petitioner relies on Section 21 [1]."
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")  # the Lead Judge is in court
    # Master -> Advocates: Mr. A's AI voice is Charon (a Gemini Live preset); others are refused.
    lawyers = {item["name"]: item for item in (await client.get("/api/v1/lawyers")).json()}
    fields = ("name", "aor_code", "mobile", "email", "address", "state", "pin")
    mr_a = {**{key: lawyers.get("Mr. A", {}).get(key, "") for key in fields}, "name": "Mr. A", "voice": "Charon"}
    saved = (
        await client.put(f"/api/v1/lawyers/{lawyers['Mr. A']['id']}", json=mr_a)
        if "Mr. A" in lawyers
        else await client.post("/api/v1/lawyers", json=mr_a)
    )
    assert saved.status_code in (200, 201), saved.text
    assert saved.json()["voice"] == "Charon"
    wrong = await client.put(f"/api/v1/lawyers/{saved.json()['id']}", json={**mr_a, "voice": "Robot"})
    assert wrong.status_code == 422
    presets = {item["name"]: item["character"] for item in (await client.get("/api/v1/meta")).json()["live_voices"]}
    assert presets["Charon"] == "Informative" and len(presets) == 30

    async def never_gone() -> bool:
        return False

    stream = hearing_hub.listen(hearing_id, never_gone)
    await anext(stream)  # hello
    async with signed_in(client, "a1", "a@bar.in") as advocate:
        body = {"id": "00000000-0000-0000-0000-0000000000a1", "model_id": model_id}
        made = await advocate.post(f"/api/v1/join/{token}/arguments/ai", json=body)
        assert made.status_code == 200, made.text
        await wait_for_voices()

        voice: list[dict[str, Any]] = []
        while not voice or voice[-1].get("status") not in ("ended", "failed"):
            event = json.loads((await asyncio.wait_for(anext(stream), 5)).removeprefix("data: "))
            if event["type"] == "voice":
                voice.append(event)
        assert [event["status"] for event in voice] == ["started", "audio", "ended"]
        assert voice[0]["name"] == "Mr. A" and voice[0]["model_label"] == "Gemini Live 1"
        audio = voice[1]
        assert audio["rate"] == 24_000 and len(base64.b64decode(audio["audio"])) == 24_000
        assert voice[2]["seconds"] == 0.5

        # Read word for word, without the citation numbers, as counsel for their side.
        call = services.speech.voice_calls[-1]
        assert call["model"] == "gemini-live-1"
        assert call["voice"] == "Charon"  # the preset chosen for Mr. A
        assert "Mr. A, counsel for the petitioner" in call["instruction"]
        assert call["texts"] == ["My Lords, the petitioner relies on Section 21."]

        # Kept as the argument's recording, and charged to the Lead Judge.
        argument = next(item for item in (await advocate.get(f"/api/v1/join/{token}/arguments")).json()["items"])
        assert argument["is_ai"] and argument["has_audio"]
        played = await advocate.get(f"/api/v1/join/{token}/arguments/{argument['id']}/audio")
        assert played.status_code == 200 and played.headers["content-type"] == "audio/wav"
        assert played.content[:4] == b"RIFF"
    calls = await _calls(services, "u1")
    voice_calls = [item for item in calls if item["kind"] == "live_voice"]
    # The text in at $0.75/M, 100 audio tokens out at $12/M (not the text $4.50/M): in micro-US$.
    text_tokens = len("My Lords, the petitioner relies on Section 21.")
    assert voice_calls and voice_calls[0]["model_label"] == "Gemini Live 1"
    assert voice_calls[0]["cost_usd"] == round(text_tokens * 0.75 + 100 * 12.0 + 0.001) / 1e6


async def test_without_a_live_voice_model_the_ai_argues_in_text_only(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    hearing_id, token = hearing_link
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    services.model_factory.reply = "My Lords."
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")
    async with signed_in(client, "a1", "a@bar.in") as advocate:
        body = {"id": "00000000-0000-0000-0000-0000000000a2", "model_id": model_id}
        assert (await advocate.post(f"/api/v1/join/{token}/arguments/ai", json=body)).status_code == 200
    await wait_for_voices()
    assert services.speech.voice_calls == []


def test_live_voice_prices_sound_and_pictures_apart_from_text() -> None:
    record = {"pricing": [LIVE_PRICES]}
    usage = Usage(10_000, 3_000, False, input_audio_tokens=4_000, input_video_tokens=1_000, output_audio_tokens=2_000)
    # Text in 5,000 x 0.75 + audio in 4,000 x 3 + video in 1,000 x 1 + text out 1,000 x 4.5 + audio out 2,000 x 12
    expected = 5_000 * 0.75 + 4_000 * 3.0 + 1_000 * 1.0 + 1_000 * 4.5 + 2_000 * 12.0
    assert compute_cost_micro_usd(record, usage, 0) == round(expected)  # micro-US$: per-million cancels
    # A model without media prices: everything at the text prices, as before.
    plain = {key: value for key, value in LIVE_PRICES.items() if "audio" not in key and "video" not in key}
    assert compute_cost_micro_usd({"pricing": [plain]}, usage, 0) == round(10_000 * 0.75 + 3_000 * 4.5)


async def test_live_voice_needs_its_media_prices_and_others_may_not_have_them(client: AsyncClient) -> None:
    without = {key: value for key, value in LIVE_PRICES.items() if "audio" not in key and "video" not in key}
    missing = await client.post("/api/v1/models", json=live_voice_body(pricing=[without]))
    assert missing.status_code == 422 and "audio input, video input and audio output" in missing.text
    chat = model_body("chat", "google_genai:gemini-x", label="X", pricing=[LIVE_PRICES])
    refused = await client.post("/api/v1/models", json=chat)
    assert refused.status_code == 422 and "only for Live Voice" in refused.text
    saved = await client.post("/api/v1/models", json=live_voice_body())
    assert saved.status_code == 201
    rate = saved.json()["current_rate"]
    assert (rate["input_audio_usd_per_million_tokens"], rate["output_audio_usd_per_million_tokens"]) == (3.0, 12.0)
