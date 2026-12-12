import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Document } from "../types";
import { EmbeddingStatusChip } from "./EmbeddingStatusChip";

const base: Omit<Document, "embedding_status" | "embedded_chunk_count" | "total_chunk_count"> = {
  id: "d",
  category: "writ-petition",
  filename: "Petition.pdf",
  uploaded_at: null,
  chunk_count: null,
  chunk_size_chars: null,
  chunk_overlap_chars: null,
  char_count: 437_743,
  embedding_error: null,
  source: null,
  summary_of: null,
  has_prompt: false,
  summary_model_label: null,
  summary_thinking_label: null,
  page_count: null,
  pages_read_count: 0,
  pages_unread_count: 0,
  read_model_label: null,
  read_page_done: null,
  read_page_total: null,
  pages_failed: [],
  cleaning_status: "not_required",
  cleaning_error: null,
  cleaned_pages: [],
  pages_failed_reason: null,
  filed_by_side: null,
  filed_by: [],
  petitioner_advocates: [],
  respondent_advocates: [],
  header: null,
  judges: [],
  hearing_date: null,
  hearing_date_iso: null,
};

describe("EmbeddingStatusChip", () => {
  it("says the Chunk Size it was embedded with, when known", () => {
    const embedded = { ...base, embedded_chunk_count: null, total_chunk_count: null } as const;
    const { rerender } = render(
      <EmbeddingStatusChip
        document={{ ...embedded, embedding_status: "embedded", chunk_count: 5, chunk_size_chars: 1677 }}
      />,
    );
    expect(screen.getByText("Embedded · 5 chunks of 1,677")).toBeInTheDocument();
    rerender(
      <EmbeddingStatusChip document={{ ...embedded, embedding_status: "embedded", chunk_count: 8 }} />,
    );
    expect(screen.getByText("Embedded · 8 chunks")).toBeInTheDocument(); // embedded before it was recorded
  });

  it("shows how many chunks are embedded so far", () => {
    const document: Document = {
      ...base,
      embedding_status: "embedding",
      embedded_chunk_count: 125,
      total_chunk_count: 512,
    };
    render(<EmbeddingStatusChip document={document} />);
    expect(screen.getByText("Embedding… 125/512")).toBeInTheDocument();
  });

  it("says just Embedding… before the count is known", () => {
    const document: Document = {
      ...base,
      embedding_status: "embedding",
      embedded_chunk_count: null,
      total_chunk_count: null,
    };
    render(<EmbeddingStatusChip document={document} />);
    expect(screen.getByText("Embedding…")).toBeInTheDocument();
  });
});
