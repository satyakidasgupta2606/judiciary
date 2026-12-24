# ruff: noqa: F811  (the Court Room fixtures, imported for these tests)
"""Points for the Human: an advocate's own private notes, which the AI reviews against their
latest argument and adds to (marked AI), with undo."""

from __future__ import annotations

from typing import Any

from httpx import AsyncClient

from tests.test_court_room import (  # noqa: F401
    argument,
    bench,
    fresh_join_limits,
    hearing_link,
    signed_in,
)

ARGUMENT_ID = "00000000-0000-0000-0000-0000000000c1"


async def test_the_ai_reviews_the_advocates_argument_and_adds_to_their_points(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    hearing_id, token = hearing_link
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")  # the Lead Judge is in court
    path = f"/api/v1/join/{token}/human-points"
    review = {"model_id": model_id, "thinking_level": "Low"}
    async with signed_in(client, "a1", "a@bar.in") as advocate:
        assert (await advocate.get(path)).json()["text"] == ""
        saved = await advocate.put(path, json={"text": "- Stress Rule 21A notices."})
        assert saved.status_code == 200 and saved.json()["text"] == "- Stress Rule 21A notices."

        # No review yet: nothing for Prompt and Passages.
        assert (await advocate.get(path)).json()["has_review_prompt"] is False
        assert (await advocate.get(f"{path}/review/prompt")).json()["code"] == "review_not_kept"

        # Nothing to review before an argument of their own.
        early = await advocate.post(f"{path}/review", json=review)
        assert early.status_code == 409 and early.json()["code"] == "no_argument_yet"

        made = await advocate.post(
            f"/api/v1/join/{token}/arguments", **argument(ARGUMENT_ID, "My Lords, Aadhaar was accepted alone.")
        )
        assert made.status_code == 200, made.text
        services.model_factory.reply = (
            "- Stress Rule 21A notices.\n- (AI) Correct yourself: the order accepts Aadhaar only with "
            "one of the 11 documents (24 June order)."
        )
        reviewed = await advocate.post(f"{path}/review", json=review)
        assert reviewed.status_code == 200, reviewed.text
        body = reviewed.json()
        assert body["text"].endswith("(24 June order).") and body["previous_text"] == "- Stress Rule 21A notices."
        assert body["reviewed_at"] and body["model_label"]
        assert services.model_factory.thinking_levels[-1] == "Low"

        # Prompt and Passages in their box: what the review was given.
        assert body["has_review_prompt"] is True
        prompt = await advocate.get(f"{path}/review/prompt")
        assert prompt.status_code == 200, prompt.text
        assert "Aadhaar was accepted alone" in str(prompt.json())
        passages = await advocate.get(f"{path}/review/passages")
        assert passages.status_code == 200, passages.text

        # Undo: the advocate saves the earlier text back.
        undone = await advocate.put(path, json={"text": body["previous_text"]})
        assert undone.json()["text"] == "- Stress Rule 21A notices."

    # Private: the other side has their own (empty) points, and judges have none.
    async with signed_in(client, "b1", "b@bar.in") as other_side:
        assert (await other_side.get(path)).json()["text"] == ""
        # The review's prompt is the first advocate's alone.
        assert (await other_side.get(f"{path}/review/prompt")).json()["code"] == "review_not_kept"
    refused = await client.get(path)
    assert refused.status_code == 403 and refused.json()["code"] == "advocates_only"
