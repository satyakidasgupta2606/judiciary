from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.rag.parts import split_into_parts
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload

BASE = f"/api/v1/cases/{CASE_ID}/documents"
URL = f"{BASE}/court-proceedings/Day 1.pdf/summary"


async def test_a_short_document_is_written_up_section_by_section_in_one_call(
    client: AsyncClient, services: Any, case: dict[str, Any]
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    services.model_factory.reply = "Section written up."
    response = await client.post(URL, json={"model_id": "gpt-4.1"})
    assert response.status_code == 200
    body = response.json()
    assert body["summary"] == "Section written up."  # one part: no overview, no headings
    assert body["sent_chars"] == body["document_chars"] > 0 and body["part_count"] == 1
    # The model's whole Output Token Limit (GPT-4.1's pricing line: 32,768), no cap of the app's own.
    assert body["max_output_tokens"] == 32_768
    model_id, max_tokens, _ = services.model_factory.calls[-1]
    assert (model_id, max_tokens) == ("gpt-4.1", 32_768)
    assert body["warnings"] == [] and body["is_cut_off"] is False
    assert body["thinking_label"] == "none"  # GPT-4.1 doesn't think
    (call,) = body["prompt"]
    assert call["label"] == "The document"
    system, human = call["messages"]
    assert "section-by-section" in system["content"] and "Rule 21A is not Section 21A" in system["content"]
    assert "not findings of the court" in system["content"] and "every judgment relied on" in system["content"]
    assert human["content"].startswith("DOCUMENT: Day 1.pdf\n\n<documents>")  # no "PART 1 OF 1"
    assert human["content"].endswith("Write the detailed, section-by-section summary of this document.")
    kinds = [call["kind"] for call in (await client.get("/api/v1/me/usage")).json()["recent_calls"]]
    assert "summary" in kinds  # charged like any other AI call

    assert (await client.post(URL, json={})).status_code == 422
    old_body = await client.post(URL, json={"model_id": "gpt-4.1", "max_output_tokens": 3000})
    assert old_body.status_code == 422  # no Max Token any more
    assert (
        await client.post(f"{BASE}/court-proceedings/nope.pdf/summary", json={"model_id": "gpt-4.1"})
    ).status_code == 404


async def test_a_long_document_is_written_up_part_by_part_under_an_overview(
    client: AsyncClient, services: Any, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    monkeypatch.setattr(config, "SUMMARY_PART_CHARS", 1_000)
    monkeypatch.setattr(config, "SUMMARY_PART_OVERLAP_CHARS", 20)
    services.model_factory.reply = "Section written up."
    body = (await client.post(URL, json={"model_id": "gpt-4.1"})).json()
    parts = body["part_count"]
    assert parts > 1 and body["sent_chars"] == body["document_chars"]
    # Joined in order under headings, the overview on top; nothing combined away.
    summary = body["summary"]
    assert summary.startswith("# Overview\n\nSection written up.")
    assert all(f"# Part {n} of {parts}\n\nSection written up." in summary for n in range(1, parts + 1))
    labels = [call["label"] for call in body["prompt"]]
    assert labels == [f"Part {n} of {parts} of the document" for n in range(1, parts + 1)] + ["The overview"]
    second = body["prompt"][1]["messages"][1]["content"]
    assert f"PART 2 OF {parts} (in order; parts overlap slightly):" in second
    assert second.endswith("Write the detailed, section-by-section summary of this part.")
    assert f"Written up in {parts} parts" in body["warnings"][-1]
    usage = (await client.get("/api/v1/me/usage")).json()["recent_calls"]
    assert sum(call["kind"] == "summary" for call in usage) == parts + 1  # each part, then the overview

    monkeypatch.setattr(config, "SUMMARY_MAX_DOCUMENT_CHARS", 300)  # beyond this, the rest is left out
    body = (await client.post(URL, json={"model_id": "gpt-4.1"})).json()
    assert body["sent_chars"] == 300 and "only the first 300 were summarised" in body["warnings"][0]


def test_parts_end_at_paragraph_breaks_and_overlap() -> None:
    text = "\n\n".join(f"Paragraph {n} " + "word " * 30 for n in range(40))
    parts = split_into_parts(text, 1_000, 50)
    assert len(parts) > 1 and all(len(part) <= 1_000 for part in parts)
    assert all(part.endswith("\n\n") for part in parts[:-1])  # cut at a paragraph break
    assert parts[1].startswith(parts[0][-50:])  # overlaps the end of the part before
    assert text.endswith(parts[-1]) and split_into_parts("short", 1_000, 50) == ["short"]


async def test_save_summary_stores_and_embeds_it_under_the_original(client: AsyncClient, case: dict[str, Any]) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    body = {
        "summary": "The petitioners challenge the revision.",
        "model_label": "Gemini",
        "chunk_size_chars": 500,
        "chunk_overlap_chars": 50,
    }
    response = await client.post(f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json=body)
    assert response.status_code == 202, response.json()
    saved = response.json()["document"]
    assert saved["filename"] == "Day 1 - Summary.txt" and saved["summary_of"] == "Day 1.pdf"
    await wait_job(client, response.json()["job"]["id"])

    listed = (await client.get(BASE, params={"category": "court-proceedings"})).json()["items"]
    summary = next(item for item in listed if item["filename"] == "Day 1 - Summary.txt")
    assert summary["summary_of"] == "Day 1.pdf" and summary["embedding_status"] == "embedded"
    text = (await client.get(f"{BASE}/court-proceedings/Day 1 - Summary.txt")).text
    assert text.startswith("Summary of Day 1.pdf (Gemini)\n\nThe petitioners challenge the revision.")

    # Saving again replaces it (one summary per document); an unknown original is 404.
    again = await client.post(f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json={**body, "summary": "Newer."})
    await wait_job(client, again.json()["job"]["id"])
    listed = (await client.get(BASE, params={"category": "court-proceedings"})).json()["items"]
    assert [item["filename"] for item in listed].count("Day 1 - Summary.txt") == 1
    assert "Newer." in (await client.get(f"{BASE}/court-proceedings/Day 1 - Summary.txt")).text
    missing = await client.post(f"{BASE}/court-proceedings/nope.pdf/summary/save", json=body)
    assert missing.status_code == 404
    empty = await client.post(f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json={**body, "summary": ""})
    assert empty.status_code == 422


async def test_the_prompt_is_saved_with_the_summary_and_goes_with_it(
    client: AsyncClient, services: Any, case: dict[str, Any]
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    services.model_factory.reply = "Section written up."
    written = (await client.post(URL, json={"model_id": "gpt-4.1"})).json()
    body = {
        "summary": written["summary"],
        "model_label": written["model_label"],
        "chunk_size_chars": 500,
        "chunk_overlap_chars": 50,
        "prompt": written["prompt"],  # as the summary dialog sends it
        "thinking_label": written["thinking_label"],
    }
    saved = await client.post(f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json=body)
    await wait_job(client, saved.json()["job"]["id"])
    assert saved.json()["document"]["has_prompt"] is True

    prompt_url = f"{BASE}/court-proceedings/Day 1 - Summary.txt/prompt"
    kept = (await client.get(prompt_url)).json()
    assert kept["filename"] == "Day 1 - Summary.txt" and kept["calls"] == written["prompt"]
    listed = (await client.get(BASE, params={"category": "court-proceedings"})).json()["items"]
    assert sorted(item["filename"] for item in listed) == [
        "Day 1 - Summary.txt",
        "Day 1.pdf",
    ]  # the prompt isn't listed
    saved_row = next(item for item in listed if item["filename"] == "Day 1 - Summary.txt")
    assert saved_row["has_prompt"] is True
    assert (saved_row["summary_model_label"], saved_row["summary_thinking_label"]) == ("GPT-4.1", "none")

    # Saved again without a prompt: the old prompt is gone rather than describing another summary.
    again = await client.post(
        f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json={**body, "summary": "Edited.", "prompt": []}
    )
    await wait_job(client, again.json()["job"]["id"])
    assert again.json()["document"]["has_prompt"] is False
    missing = await client.get(prompt_url)
    assert missing.status_code == 404 and missing.json()["code"] == "prompt_not_saved"

    # Deleting the summary deletes its prompt.
    await client.post(f"{BASE}/court-proceedings/Day 1.pdf/summary/save", json=body)
    assert (await client.get(prompt_url)).status_code == 200
    await client.delete(f"{BASE}/court-proceedings/Day 1 - Summary.txt")
    assert (await client.get(prompt_url)).status_code == 404
    assert (await client.get(f"{BASE}/court-proceedings/Day 1.pdf/prompt")).status_code == 404  # not a summary


async def test_a_pdf_not_cleaned_yet_cant_be_summarized(client: AsyncClient, case: dict[str, Any]) -> None:
    from tests.test_documents import clean

    await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES, should_embed=False)
    path = f"/api/v1/cases/{CASE_ID}/documents/court-proceedings/Day 1.pdf/summary"
    refused = await client.post(path, json={"model_id": "gpt-4.1"})
    assert refused.status_code == 409 and refused.json()["code"] == "not_cleaned"
    assert "summaries then use the cleaned copy" in refused.json()["message"]
    await clean(client, "court-proceedings", "Day 1.pdf")  # no page needs it: the original is summarized
    assert (await client.post(path, json={"model_id": "gpt-4.1"})).status_code == 200


async def test_thinking_for_summary_uses_the_chosen_level_else_low(
    client: AsyncClient, services: Any, case: dict[str, Any]
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    services.model_factory.reply = "Section written up."
    for chosen, used in (("Medium", "Medium"), ("medium", "Medium"), (None, "Low"), ("Extreme", "Low")):
        body: dict[str, Any] = {"model_id": "gemini-2.5-flash-lite"}
        if chosen:
            body["thinking_level"] = chosen
        written = (await client.post(URL, json=body)).json()
        assert written["thinking_label"] == used  # the model's own spelling
        assert services.model_factory.thinking_levels[-1] == used
