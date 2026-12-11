"""Gemini 3.5 Transcribe: the Transcribe / Live Transcribe model types, recordings to text, and
live dictation in the Court Room."""

from __future__ import annotations

import json
from typing import Any

import pytest
from httpx import AsyncClient

from app.llm.output import Usage
from app.services.live_dictation import LiveDictation
from app.services.speech import _file_usage, collect_words, estimate_audio_usage, format_speakers
from tests.conftest import CASE, CASE_ID
from tests.test_court_room import bench, hearing_link  # noqa: F401 -- fixtures used by name

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
AUDIO = {"audio": ("hearing.webm", b"\x1a\x45\xdf\xa3data", "audio/webm")}


def model_body(model_type: str, provider_model_id: str, **overrides: Any) -> dict[str, Any]:
    return {
        "model_type": model_type,
        "is_reasoning_model": False,
        "provider_model_id": provider_model_id,
        "label": "Gemini 3.5 Transcribe" + (" Live" if model_type == "live_transcribe" else ""),
        "pricing": [
            {
                "input_usd_per_million_tokens": 3.5 if model_type == "live_transcribe" else 2.0,
                "input_token_limit": 1_000_000,
                "output_usd_per_million_tokens": 21.0 if model_type == "live_transcribe" else 12.0,
                "output_token_limit": 2_000,
                "effective_date": "2026-08-28",
            }
        ],
        **overrides,
    }


async def add_model(client: AsyncClient, model_type: str, provider_model_id: str) -> dict[str, Any]:
    response = await client.post("/api/v1/models", json=model_body(model_type, provider_model_id))
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _calls(services: Any, user_id: str) -> list[dict[str, Any]]:
    calls = services.db.collection("usage_summaries").document(user_id).collection("calls")
    return [snapshot.to_dict() async for snapshot in calls.stream()]


async def test_transcribe_models_are_google_only_not_thinking_and_one_enabled_per_type(client: AsyncClient) -> None:
    refused = await client.post("/api/v1/models", json=model_body("transcribe", "openai:gpt-4o-transcribe"))
    assert refused.status_code == 422 and refused.json()["code"] == "transcribe_provider_not_supported"
    # Gemini 3.5 Transcribe thinks (its output price includes thinking tokens): Reasoning Yes is fine.
    thinking = model_body("live_transcribe", "google_genai:gemini-3.5-transcribe-live", is_reasoning_model=True)
    thinking_model = await client.post("/api/v1/models", json=thinking)
    assert thinking_model.status_code == 201, thinking_model.text
    await client.delete(f"/api/v1/models/{thinking_model.json()['id']}")

    model = await add_model(client, "transcribe", "google_genai:gemini-3.5-transcribe")
    assert model["model_type"] == "transcribe" and model["id"].endswith("-transcribe")
    await add_model(client, "live_transcribe", "google_genai:gemini-3.5-transcribe-live")  # its own type
    second = await client.post(
        "/api/v1/models", json=model_body("transcribe", "google_genai:gemini-3.5-transcribe-preview")
    )
    assert second.status_code == 409 and second.json()["code"] == "transcribe_model_enabled"
    # Neither appears in the chat model picker; the meta names the Transcribe model.
    meta = (await client.get("/api/v1/meta")).json()
    assert all("Transcribe" not in option["label"] for option in meta["models"])
    assert meta["transcribe_model_label"] == "Gemini 3.5 Transcribe"


async def test_without_a_transcribe_model_whisper_transcribes_free(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    response = await client.post(f"{BASE_PATH}/transcriptions", files=AUDIO)
    body = response.json()
    assert body["model_label"] == "OpenAI Whisper" and body["has_speakers"] is False
    assert services.speech.file_calls == [] and await _calls(services, "u1") == []
    assert (await client.get("/api/v1/meta")).json()["transcribe_model_label"] is None


async def test_gemini_transcribes_with_speakers_or_the_cases_names_and_charges(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    updated = await client.put(
        f"/api/v1/cases/{CASE_ID}",
        json={
            **{key: value for key, value in CASE.items() if key != "case_number"},
            "petitioners": "1. Association for Democratic Reforms 2. Yogendra Yadav",
            "respondents": "Election Commission of India",
        },
    )
    assert updated.status_code == 200, updated.text
    await add_model(client, "transcribe", "google_genai:gemini-3.5-transcribe")

    labelled = (await client.post(f"{BASE_PATH}/transcriptions", files=AUDIO)).json()  # speakers by default
    assert labelled["has_speakers"] is True and labelled["text"].startswith("Speaker 1:")
    assert labelled["model_label"] == "Gemini 3.5 Transcribe"
    plain = (await client.post(f"{BASE_PATH}/transcriptions", files=AUDIO, data={"has_speakers": "false"})).json()
    assert plain["has_speakers"] is False and plain["text"] == "Gemini words."

    first, second = services.speech.file_calls
    assert (first["has_speakers"], first["vocabulary"]) == (True, [])  # Google can't combine the two
    assert first["model"] == "gemini-3.5-transcribe"
    assert second["vocabulary"][:3] == ["Mr. A", "Mr. B", "SIR"]  # advocates, then the short name
    assert {"Association for Democratic Reforms", "Yogendra Yadav", "Election Commission of India"} <= set(
        second["vocabulary"]
    )
    calls = await _calls(services, "u1")
    assert [call["kind"] for call in calls] == ["transcription", "transcription"]
    # 1,500 audio tokens at $2/M + 40 text tokens at $12/M = $0.00348 each.
    assert all(call["cost_usd"] == pytest.approx(0.00348) for call in calls)


def test_speaker_paragraphs_follow_the_word_annotations() -> None:
    text = "May it please the court. Proceed. Thank you."
    words = [
        {"type": "word_info", "text": "May", "speaker": "spk_2", "start_index": 0},
        {"type": "word_info", "text": "court.", "speaker": "spk_2", "start_index": 18},
        {"type": "word_info", "text": "Proceed.", "speaker": "spk_1", "start_index": 25},
        {"type": "word_info", "text": "Thank", "speaker": "spk_2", "start_index": 34},
    ]
    assert format_speakers(text, words) == (
        "Speaker 1: May it please the court.\n\nSpeaker 2: Proceed.\n\nSpeaker 1: Thank you."
    )
    no_indexes = [{key: value for key, value in word.items() if key != "start_index"} for word in words]
    assert format_speakers(text, no_indexes).startswith("Speaker 1: May court.")
    assert format_speakers(text, []) == text

    content = type("Content", (), {"annotations": [words[0], {"type": "url_citation"}]})()
    step = type("Step", (), {"content": [content]})()
    assert collect_words(type("Interaction", (), {"steps": [step]})()) == [words[0]]
    assert estimate_audio_usage("one two three four five").input_tokens == 50  # 2 s of speech
    usage = type("Usage", (), {"total_input_tokens": 1500, "total_output_tokens": 40, "total_thought_tokens": 60})()
    assert _file_usage(type("Interaction", (), {"usage": usage})(), "") == Usage(1500, 100, False)


class FakeSocket:
    """A browser on the live-dictation WebSocket: signs in, sends frames, then Stop."""

    def __init__(self, authorization: str, frames: list[bytes], *, should_stop: bool = True) -> None:
        self.first = {"authorization": authorization}
        self.incoming: list[dict[str, Any]] = [{"type": "websocket.receive", "bytes": frame} for frame in frames]
        self.incoming.append(
            {"type": "websocket.receive", "text": json.dumps({"type": "stop"})}
            if should_stop
            else {"type": "websocket.disconnect"}
        )
        self.sent: list[dict[str, Any]] = []
        self.is_closed = False

    async def accept(self) -> None: ...

    async def receive_json(self) -> dict[str, Any]:
        return self.first

    async def receive(self) -> dict[str, Any]:
        return self.incoming.pop(0)

    async def send_json(self, message: dict[str, Any]) -> None:
        self.sent.append(message)

    async def close(self, code: int = 1000) -> None:
        self.is_closed = True


@pytest.mark.usefixtures("bench")
async def test_live_dictation_streams_words_and_charges_the_lead_judge(
    client: AsyncClient,
    hearing_link: tuple[str, str],  # noqa: F811
    services: Any,
) -> None:
    _, token = hearing_link
    lawyers = (await client.get("/api/v1/lawyers")).json()
    assert lawyers  # the advocates have emails (hearing_link)
    socket = FakeSocket("Bearer a1:a@bar.in", [b"\x00" * 32_000, b"\x00" * 16_000])  # 1.5 s of audio

    off = FakeSocket("Bearer a1:a@bar.in", [])
    await LiveDictation(services, off, token).run()  # type: ignore[arg-type]
    assert off.sent == [
        {
            "type": "error",
            "code": "live_dictation_off",
            "message": "Gemini live dictation is switched off. Use the browser's.",
        }
    ]

    await add_model(client, "live_transcribe", "google_genai:gemini-3.5-transcribe-live")
    info = (await client.get(f"/api/v1/join/{token}")).json()
    assert info["live_dictation_model_label"] == "Gemini 3.5 Transcribe Live"
    await LiveDictation(services, socket, token).run()  # type: ignore[arg-type]
    assert socket.sent == [
        {"type": "ready", "model_label": "Gemini 3.5 Transcribe Live"},
        {"type": "interim", "text": "word1"},
        {"type": "interim", "text": "word2"},
        {"type": "final", "text": "word1 word2"},
        {"type": "done", "seconds": 1.5},
    ]
    assert socket.is_closed
    vocabulary = services.speech.live_calls[-1]["vocabulary"]
    assert {"Mr. A", "Mr. B", "Association for Democratic Reforms"} <= set(vocabulary)
    assert len(info["bench"]) == 2 and set(info["bench"]) <= set(vocabulary)

    # Charged to the Lead Judge (u1): 1.5 s x 25 tokens, none to the advocate who dictated.
    (call,) = [call for call in await _calls(services, "u1") if call["kind"] == "live_dictation"]
    assert call["input_tokens"] == 38 and call["is_estimated"] is True
    assert await _calls(services, "a1") == []


@pytest.mark.usefixtures("bench")
async def test_live_dictation_needs_someone_on_the_hearing(
    client: AsyncClient,
    hearing_link: tuple[str, str],  # noqa: F811
    services: Any,
) -> None:
    _, token = hearing_link
    await add_model(client, "live_transcribe", "google_genai:gemini-3.5-transcribe-live")
    stranger = FakeSocket("Bearer x9:someone@else.in", [b"\x00" * 3200])
    await LiveDictation(services, stranger, token).run()  # type: ignore[arg-type]
    assert stranger.sent[0]["type"] == "error" and services.speech.live_calls == []
    unsigned = FakeSocket("", [])
    await LiveDictation(services, unsigned, token).run()  # type: ignore[arg-type]
    assert unsigned.sent[0]["code"] == "unauthorized"

    # The browser leaving mid-dictation still charges what was heard.
    gone = FakeSocket("Bearer a1:a@bar.in", [b"\x00" * 32_000], should_stop=False)
    await LiveDictation(services, gone, token).run()  # type: ignore[arg-type]
    (call,) = [call for call in await _calls(services, "u1") if call["kind"] == "live_dictation"]
    assert call["input_tokens"] == 25


def test_the_gemini_client_asks_for_the_v1beta_api(monkeypatch: pytest.MonkeyPatch) -> None:
    """Gemini 3.5 Transcribe is only under v1beta: on v1 Google answers 404 model not found."""
    from app import config
    from app.services.speech import GeminiSpeech

    monkeypatch.setattr(config, "GOOGLE_API_KEY", "test-key")
    client = GeminiSpeech()._get_client()
    assert client._api_client._http_options.api_version == "v1beta"
