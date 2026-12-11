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

  it("shows image pages being read before the chunks are embedded", () => {
    const document: Document = {
      ...base,
      embedding_status: "embedding",
      embedded_chunk_count: null,
      total_chunk_count: null,
      read_page_done: 12,
      read_page_total: 91,
    };
    render(<EmbeddingStatusChip document={document} />);
    expect(screen.getByText("Reading pages… 12/91")).toBeInTheDocument();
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
