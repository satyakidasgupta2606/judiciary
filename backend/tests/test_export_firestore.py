"""Exporting Firestore to JSON with a schema worked out from the documents."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from scripts.export_firestore import export_database, schema_key, to_json, write_export
from tests.fakes import FakeFirestore


async def _database() -> FakeFirestore:
    db = FakeFirestore()
    await (
        db.collection("cases")
        .document("wp-c-640-2025")
        .set(
            {"case_number": "WP(C) 640/2025", "court": "Supreme Court", "created_at": datetime(2026, 7, 5, tzinfo=UTC)}
        )
    )
    await db.collection("cases").document("wp-c-1-2026").set({"case_number": "WP(C) 1/2026", "court": None})
    # The thread document itself was never written: only its turns exist.
    turns = db.collection("threads").document("u1__wp-c-640-2025").collection("turns")
    await turns.document("t1").set(
        {
            "question": "Article 14?",
            "usage": {"input_tokens": 10, "is_estimated": False},
            "sources": [{"filename": "a.pdf", "score": 0.9}, {"filename": "b.pdf"}],
        }
    )
    return db


async def test_schema_lists_fields_types_and_counts_including_subcollections() -> None:
    export = await export_database(await _database(), only=None, with_data=True)

    cases = export.schema["cases"]
    assert cases.document_count == 2
    assert dict(cases.fields["court"].types) == {"string": 1, "null": 1}
    assert dict(cases.fields["created_at"].types) == {"timestamp": 1} and cases.fields["created_at"].count == 1

    turns = export.schema["threads/{id}/turns"]
    assert turns.document_count == 1
    assert dict(turns.fields["usage.input_tokens"].types) == {"integer": 1}
    assert dict(turns.fields["sources[]"].types) == {"map": 2}
    assert dict(turns.fields["sources[].score"].types) == {"float": 1}
    assert turns.fields["sources[].filename"].count == 1  # one document, two items
    assert "threads" not in export.schema or export.schema["threads"].document_count == 0


async def test_only_chosen_collections_are_exported() -> None:
    export = await export_database(await _database(), only={"cases"}, with_data=False)
    assert set(export.schema) == {"cases"} and not export.data


def test_to_json_tags_types_json_lacks() -> None:
    value = {"at": datetime(2026, 7, 5, tzinfo=UTC), "raw": b"\x00\x01", "list": [1, "a"]}
    assert to_json(value) == {
        "at": {"__timestamp__": "2026-07-05T00:00:00+00:00"},
        "raw": {"__bytes_base64__": "AAE="},
        "list": [1, "a"],
    }


def test_schema_key_replaces_document_ids() -> None:
    assert schema_key("threads/u1__wp-c-1/turns") == "threads/{id}/turns"
    assert schema_key("balances/u1/payments") == "balances/{id}/payments"


async def test_write_export_creates_schema_and_data_files(tmp_path: Path) -> None:
    export = await export_database(await _database(), only=None, with_data=True)
    folder = write_export(export, "judiciary-test", tmp_path, with_data=True)

    schema_md = (folder / "schema.md").read_text(encoding="utf-8")
    assert "## `threads/{id}/turns` (1 document)" in schema_md and "| `court` | null (1), string (1) | 2 |" in schema_md
    assert "exist only as parents of subcollections" in schema_md  # threads/{id} itself was never written
    assert "WP(C) 640/2025" not in schema_md  # the schema never holds values
    cases = json.loads((folder / "data" / "cases.json").read_text(encoding="utf-8"))
    assert {document["id"] for document in cases} == {"wp-c-640-2025", "wp-c-1-2026"}
    turns_file = folder / "data" / "threads__u1__wp-c-640-2025__turns.json"
    assert json.loads(turns_file.read_text(encoding="utf-8"))[0]["data"]["question"] == "Article 14?"


async def test_schema_only_writes_no_data(tmp_path: Path) -> None:
    export = await export_database(await _database(), only=None, with_data=False)
    folder = write_export(export, "p", tmp_path, with_data=False)
    assert (folder / "schema.json").exists() and not (folder / "data").exists()
