import { fireEvent, screen, within } from "@testing-library/react";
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
  it("puts Thinking for summary beside Read pages with: Low until chosen, then remembered", async () => {
    renderPanel();
    await userEvent.click(await screen.findByText("Chunking settings"));
    const thinking = await screen.findByRole("combobox", { name: "Thinking for summary" });
    expect(thinking).toHaveValue("Low");
    expect(
      within(thinking)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Off", "Low", "Medium", "High"]);
    const row = thinking.closest(".grid");
    expect(row).toContainElement(screen.getByRole("combobox", { name: "Read pages with" }));
    await userEvent.selectOptions(thinking, "Medium");
    expect(thinking).toHaveValue("Medium");
    expect(localStorage.getItem("judiciary.summary_thinking_level")).toBe("Medium");
  });

  it("starts closed, showing the current values, and opens to the two sliders", async () => {
    localStorage.setItem("judiciary.chunk_size_chars", "795"); // saved before the new defaults
    localStorage.setItem("judiciary.chunk_overlap_chars", "133");
    renderPanel();
    expect(
      await screen.findByText("2,000 characters · 350 overlap · Read pages: Gemini 3.5 Flash Lite"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByText("Chunking settings"));

    const size = screen.getByRole("slider", { name: "Chunk Size (characters)" });
    expect(size).toHaveValue("2000");
    expect(size).toHaveAttribute("max", "6000");
    const overlap = screen.getByRole("slider", { name: "Chunk Overlap (characters)" });
    expect(overlap).toHaveValue("350");
    expect(overlap).toHaveAttribute("max", "2000"); // the full range, whatever the chunk size
    expect(screen.getByText("Set it to 1/6th of chunk size")).toBeInTheDocument();
    // The explanations sit behind each slider's "?" and are read out as its description.
    expect(size).toHaveAccessibleDescription(/^Smaller chunks \(closer to one verse\/paragraph\)/);
    expect(overlap).toHaveAccessibleDescription(/must be less than the chunk size/);
    expect(screen.queryByText(/Smaller chunks/, { selector: "p" })).not.toBeInTheDocument();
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
    expect(screen.queryByText(/can go up to/)).not.toBeInTheDocument(); // no running note

    fireEvent.change(overlap, { target: { value: "1500" } }); // dragged past the chunk size
    expect(overlap).toHaveValue("99"); // stops just below it
    expect(
      screen.getByText("100 characters · 99 overlap · Read pages: Gemini 3.5 Flash Lite"),
    ).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.chunk_size_chars.v2")).toBe("100");
  });
});

describe("Embedding uses the chunking settings", () => {
  it("has no Max Token: summaries are written up section by section with their own budget", async () => {
    renderWithClient(
      <PreferencesProvider>
        <ChunkingSettingsPanel />
      </PreferencesProvider>,
    );
    await userEvent.click(await screen.findByText(/^Chunking settings/));
    expect(
      screen.getByText("2,000 characters · 350 overlap · Read pages: Gemini 3.5 Flash Lite"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("slider").map((slider) => slider.getAttribute("aria-label") ?? ""),
    ).toHaveLength(2);
    expect(screen.queryByRole("slider", { name: "Max Token" })).not.toBeInTheDocument();
  });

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
      chunk_size_chars: null,
      chunk_overlap_chars: null,
      char_count: null,
      header: null,
      hearing_date: null,
      hearing_date_iso: null,
      embedded_chunk_count: null,
      total_chunk_count: null,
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

    // The scanner icon cleans with the model chosen under Read pages with.
    let cleanedWith: unknown = null;
    server.use(
      http.post(`${API}/cases/c1/documents/acts/:filename/cleaning`, async ({ request }) => {
        cleanedWith = await request.json();
        return HttpResponse.json({ id: "j2", type: "clean_document", status: "queued" }, { status: 202 });
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Check and clean Act.pdf again" }));
    await expect.poll(() => cleanedWith).toEqual({ read_model_id: "gemini-3.5-flash-lite-read" });
  });

  it("chooses the Read Pages model the scanner icon cleans with", async () => {
    localStorage.clear();
    renderPanel();
    await userEvent.click(await screen.findByText("Chunking settings"));
    const reader = screen.getByRole("combobox", { name: "Read pages with" });
    expect(reader).toHaveValue("gemini-3.5-flash-lite-read"); // the first enabled one
    expect(
      within(reader)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Gemini 3.5 Flash Lite"]); // no "None": cleaning needs a model
    expect(screen.getByText(/The scanner icon on a PDF checks its pages/)).toBeInTheDocument();
    expect(
      screen.getByText("2,000 characters · 350 overlap · Read pages: Gemini 3.5 Flash Lite"),
    ).toBeInTheDocument();
  });
});
