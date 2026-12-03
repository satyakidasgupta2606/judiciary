import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentList } from "@/features/documents/components/DocumentList";
import type { Document } from "@/features/documents/types";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { ChunkingSettingsPanel } from "./ChunkingSettings";
import { PreferencesProvider } from "./PreferencesProvider";

beforeEach(() => localStorage.clear());

function renderPanel() {
  renderWithClient(
    <PreferencesProvider>
      <ChunkingSettingsPanel />
    </PreferencesProvider>,
  );
}

describe("ChunkingSettingsPanel", () => {
  it("starts closed, showing the current values, and opens to the two sliders", async () => {
    localStorage.setItem("judiciary.chunk_size_chars", "795"); // saved before the new defaults
    localStorage.setItem("judiciary.chunk_overlap_chars", "133");
    renderPanel();
    expect(await screen.findByText("2,000 characters · 350 overlap")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Chunking settings"));

    const size = screen.getByRole("slider", { name: "Chunk Size (characters)" });
    expect(size).toHaveValue("2000");
    expect(size).toHaveAttribute("max", "6000");
    const overlap = screen.getByRole("slider", { name: "Chunk Overlap (characters)" });
    expect(overlap).toHaveValue("350");
    expect(overlap).toHaveAttribute("max", "2000"); // the full range, whatever the chunk size
    expect(screen.getByText("Set it to 1/6th of chunk size")).toBeInTheDocument();
    expect(screen.getByText(/Smaller chunks \(closer to one verse\/paragraph\)/)).toBeInTheDocument();
  });

  it("keeps the overlap below the chunk size and remembers the choice", async () => {
    renderPanel();
    await userEvent.click(await screen.findByText("Chunking settings"));
    fireEvent.change(screen.getByRole("slider", { name: "Chunk Size (characters)" }), {
      target: { value: "100" },
    });
    const overlap = screen.getByRole("slider", { name: "Chunk Overlap (characters)" });
    expect(overlap).toHaveValue("99"); // was 350: pulled down below the new size
    expect(overlap).toHaveAttribute("max", "2000");
    expect(screen.getByText(/so it can go up to 99 now/)).toBeInTheDocument();

    fireEvent.change(overlap, { target: { value: "1500" } }); // dragged past the chunk size
    expect(overlap).toHaveValue("99"); // stops just below it
    expect(screen.getByText("100 characters · 99 overlap")).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.chunk_size_chars.v2")).toBe("100");
  });
});

describe("Embedding uses the chunking settings", () => {
  it("sends the chosen size and overlap with the Embed button", async () => {
    localStorage.setItem("judiciary.chunk_size_chars.v2", "400");
    localStorage.setItem("judiciary.chunk_overlap_chars.v2", "66");
    const document: Document = {
      id: "c1__acts__Act.pdf",
      category: "acts",
      filename: "Act.pdf",
      embedding_status: "pending",
      embedding_error: null,
      chunk_count: null,
      header: null,
      hearing_date: null,
      judges: [],
      source: "copied",
      uploaded_at: "2026-07-05T10:00:00Z",
    };
    let sent: unknown = null;
    server.use(
      http.get(`${API}/cases/c1/documents`, () =>
        HttpResponse.json({ items: [document], next_cursor: null }),
      ),
      http.post(`${API}/cases/c1/documents/acts/:filename/embedding`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ id: "j1", type: "embed_document", status: "queued" }, { status: 202 });
      }),
    );
    renderWithClient(
      <PreferencesProvider>
        <SnackbarProvider>
          <DocumentList caseId="c1" category="acts" emptyText="None" />
        </SnackbarProvider>
      </PreferencesProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Embed Act.pdf" }));
    await screen.findByText("Embedding Act.pdf…");
    expect(sent).toEqual({ chunk_size_chars: 400, chunk_overlap_chars: 66 });
  });
});
