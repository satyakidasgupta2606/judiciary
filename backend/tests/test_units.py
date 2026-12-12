from __future__ import annotations

from pathlib import Path

import pytest
from langchain_core.messages import AIMessage

from app.core.errors import AppError
from app.domain.paths import build_case_id, sanitize_filename
from app.infra.blob_store import LocalBlobStore, PathOutsideRootError
from app.llm.output import Usage, get_message_text, get_usage, has_hit_output_limit
from app.rag.context import build_sources, format_sources, select_hits
from app.rag.vector_store import Hit, VectorStore
from app.repositories.base import get_utc_now
from app.services.pdf_export import convert_markdown_to_flowable
from app.services.proceeding_parser import parse_court_proceeding
from tests.fakes import FakeEmbedder, FakeEmbedderProvider


def test_parse_court_proceeding_reads_the_header_and_date_but_not_judges() -> None:
    text = (
        "IN THE HIGH COURT\nCORAM:\nHON'BLE MR. JUSTICE A. B. SHAH\n"
        "HON'BLE MS. JUSTICE C. RAO\n\nORDER\nDated: 5 May 2024"
    )
    parsed = parse_court_proceeding(text)
    assert parsed["header"] == "IN THE HIGH COURT"
    assert "judges" not in parsed  # judges are chosen in the app, never read from the text
    assert parsed["hearing_date"] == "5 May 2024"


def test_build_case_id_with_punctuation_returns_kebab_case_slug() -> None:
    assert build_case_id("WP(C) 123/2024") == "wp-c-123-2024"
    assert build_case_id("  Crl.A. No. 5 of 2025 ") == "crl-a-no-5-of-2025"
    with pytest.raises(AppError):
        build_case_id("//")


def test_sanitize_filename_with_path_and_odd_characters_returns_safe_name() -> None:
    assert sanitize_filename("C:\\docs\\..\\Order <1>.PDF", allowed_extensions=(".pdf",)) == "Order _1_.pdf"
    with pytest.raises(AppError):
        sanitize_filename("evil.pdf.exe", allowed_extensions=(".pdf",))


def test_get_utc_now_returns_iso_with_z_suffix() -> None:
    assert get_utc_now().endswith("Z")


def test_convert_markdown_to_flowable_with_markup_escapes_it() -> None:
    converted = convert_markdown_to_flowable("# Title\n**bold** <script>\n- item")
    assert converted == "<b>Title</b><br/><b>bold</b> &lt;script&gt;<br/>•  item"


def test_has_hit_output_limit_with_provider_reasons_detects_cut_off() -> None:
    assert has_hit_output_limit(AIMessage("x", response_metadata={"finish_reason": "MAX_TOKENS"}))
    assert has_hit_output_limit(AIMessage("x", response_metadata={"finish_reason": "length"}))
    assert not has_hit_output_limit(AIMessage("x", response_metadata={"finish_reason": "stop"}))


def test_get_message_text_with_content_blocks_returns_text_only() -> None:
    message = AIMessage(content=[{"type": "reasoning", "text": "hmm"}, {"type": "text", "text": "answer"}])
    assert get_message_text(message) == "answer"


def test_select_hits_with_overlap_and_budget_drops_duplicates() -> None:
    hits = [
        Hit("a", "f", "d", "x" * 300, 0.9),
        Hit("a", "f", "d", "x" * 250, 0.8),
        Hit("b", "g", "d", "y" * 300, 0.7),
        Hit("c", "h", "d", "z" * 300, 0.6),
    ]
    kept = select_hits(hits, max_chars=700)
    assert [hit.category for hit in kept] == ["a", "b"]  # overlap dropped, budget respected
    assert format_sources(build_sources(kept)).startswith("[1] Source: a — f")


async def test_delete_document_from_index_reuses_stored_vectors(tmp_path: Path) -> None:
    blob_store, embedder = LocalBlobStore(tmp_path), FakeEmbedder(32)
    store = VectorStore(blob_store, FakeEmbedderProvider(embedder), dimensions=32)
    await store.upsert_document("C/S", "acts", document_id="1", filename="a.pdf", chunks=["alpha beta", "gamma"])
    await store.upsert_document("C/S", "acts", document_id="2", filename="b.pdf", chunks=["delta epsilon"])
    calls_before = embedder.document_calls
    deleted_count = await store.delete_document("C/S", "acts", "a.pdf")
    assert deleted_count == 2 and embedder.document_calls == calls_before  # no re-embedding
    data = await store.load("C/S", "acts")
    assert data.size == 1 and list(data.documents) == ["b.pdf"]
    # Re-upserting the same document replaces its chunks (idempotent).
    await store.upsert_document("C/S", "acts", document_id="2", filename="b.pdf", chunks=["delta", "zeta"])
    assert (await store.load("C/S", "acts")).size == 2
    result = await store.search("C/S", ["acts", "orders"], "zeta", top_k_per_category=5, top_k_overall=1)
    assert [hit.text for hit in result.hits] == ["zeta"]


async def test_local_blob_store_with_key_outside_root_refuses_it(tmp_path: Path) -> None:
    store = LocalBlobStore(tmp_path / "root")
    await store.put("supreme-court/c1/documents/acts/a.pdf", b"%PDF-1", "application/pdf")
    assert await store.get("supreme-court/c1/documents/acts/a.pdf") == b"%PDF-1"
    assert [blob.name for blob in await store.list_blobs("supreme-court/c1/documents/acts/")] == [
        "supreme-court/c1/documents/acts/a.pdf"
    ]
    for key in ("../outside.txt", "supreme-court/../../outside.txt", "/etc/passwd"):
        with pytest.raises(PathOutsideRootError):
            await store.put(key, b"x", "text/plain")
    assert not (tmp_path / "outside.txt").exists()


def test_get_usage_reads_thinking_tokens_inside_output() -> None:
    message = AIMessage(
        content="answer",
        usage_metadata={
            "input_tokens": 1141,
            "output_tokens": 2044,
            "total_tokens": 3185,
            "output_token_details": {"reasoning": 1896},
        },
    )
    usage = get_usage(message, prompt_chars=0)
    assert (usage.input_tokens, usage.output_tokens, usage.thinking_tokens) == (1141, 2044, 1896)
    assert (usage + Usage(1, 2, False, 3)).thinking_tokens == 1899


def test_get_usage_without_thinking_details_counts_none() -> None:
    message = AIMessage(content="answer", usage_metadata={"input_tokens": 5, "output_tokens": 7, "total_tokens": 12})
    assert get_usage(message, prompt_chars=0).thinking_tokens == 0


def test_chunking_joins_scraps_and_drops_dividers() -> None:
    from app.rag.text import join_scraps, split_text

    big = "The Court directed the Election Commission to display the lists. " * 24  # ~1,600 characters
    text = f"Summary of 19 January order.pdf\n\n{big}\n\n---\n\n### Order\n\n{big}\n\n*(Signed by the Registrar.)*"
    chunks = split_text(text, chunk_size_chars=1677, chunk_overlap_chars=170)
    assert len(chunks) == 2  # not heading / body / divider+heading / body / signature
    assert chunks[0].startswith("Summary of 19 January order.pdf\n\nThe Court")  # the heading goes with what follows
    assert chunks[1].startswith("### Order") and chunks[1].endswith("*(Signed by the Registrar.)*")  # signature: before
    assert not any("---" in chunk for chunk in chunks)
    assert join_scraps(["Heading", "Heading\n\nBody text that already carries it"], 50) == [
        "Heading\n\nBody text that already carries it"
    ]  # carried there as overlap: not repeated
    assert join_scraps(["Only a short document."], 200) == ["Only a short document."]
    assert join_scraps(["***", "§ 1 text"], 2) == ["§ 1 text"]  # nothing but symbols: dropped
