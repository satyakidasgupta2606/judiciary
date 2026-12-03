from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient

from scripts.import_documents import collect_files, import_documents
from tests.conftest import CASE_ID, make_pdf


async def test_import_documents_without_apply_lists_files_and_writes_nothing(
    case: dict[str, Any], services: Any, tmp_path: Path
) -> None:
    (tmp_path / "Act 1950.pdf").write_bytes(make_pdf(["Representation of the People Act."]))
    (tmp_path / "notes.docx").write_bytes(b"ignored")
    results = await import_documents(services, CASE_ID, "acts", collect_files([tmp_path]), should_apply=False)
    assert [(result.filename, result.status) for result in results] == [("Act 1950.pdf", "would_add")]
    assert not [key for key in services.blob_store.objects if "/documents/" in key]


async def test_import_documents_with_apply_stores_embeds_and_reports_failures(
    client: AsyncClient, case: dict[str, Any], services: Any, tmp_path: Path
) -> None:
    (tmp_path / "Act 1950.pdf").write_bytes(make_pdf(["Representation of the People Act 1950, section 21."]))
    (tmp_path / "fake.pdf").write_bytes(b"not a pdf")
    results = await import_documents(services, CASE_ID, "acts", collect_files([tmp_path]), should_apply=True)
    by_name = {result.source.name: result for result in results}
    assert by_name["Act 1950.pdf"].status == "imported" and by_name["Act 1950.pdf"].chunk_count >= 1
    assert by_name["fake.pdf"].status == "failed" and "not a valid PDF" in by_name["fake.pdf"].message

    # The app sees the import exactly like an upload.
    documents = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "acts"})).json()["items"]
    assert [(document["filename"], document["embedding_status"]) for document in documents] == [
        ("Act 1950.pdf", "embedded")
    ]


async def test_import_documents_with_unknown_case_exits(services: Any, tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="No case with id"):
        await import_documents(services, "missing", "acts", [], should_apply=True)
