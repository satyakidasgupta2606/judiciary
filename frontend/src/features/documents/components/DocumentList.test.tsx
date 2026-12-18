import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { Document } from "../types";
import { DocumentList } from "./DocumentList";

const DOCUMENT: Document = {
  id: "c1__acts__Aadhaar Act, 2016.pdf",
  category: "acts",
  filename: "Aadhaar Act, 2016.pdf",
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

const JOB = { id: "j1", type: "embed_document", status: "queued" };

function renderList(documents: Document[]) {
  let current = documents;
  const embedded: string[] = [];
  server.use(
    http.get(`${API}/cases/c1/documents`, () => HttpResponse.json({ items: current, next_cursor: null })),
    http.post(`${API}/cases/c1/documents/acts/:filename/embedding`, ({ params }) => {
      embedded.push(String(params.filename));
      current = current.map((document) => ({ ...document, embedding_status: "queued" as const }));
      return HttpResponse.json(JOB, { status: 202 });
    }),
  );
  renderWithClient(
    <MemoryRouter>
      <SnackbarProvider>
        <DocumentList caseId="c1" category="acts" emptyText="No acts yet." />
      </SnackbarProvider>
    </MemoryRouter>,
  );
  return embedded;
}

describe("DocumentList downloads", () => {
  it("downloads the cleaned copy of a cleaned PDF beside the original", async () => {
    let fetched = "";
    server.use(
      http.get(`${API}/cases/c1/documents/acts/:filename/cleaned`, ({ params }) => {
        fetched = String(params.filename);
        return new HttpResponse(new Blob(["%PDF-"]), {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );
    URL.createObjectURL = () => "blob:cleaned";
    URL.revokeObjectURL = () => undefined;
    renderList([
      { ...DOCUMENT, embedding_status: "embedded", cleaning_status: "cleaned", cleaned_pages: [2] },
    ]);
    await userEvent.click(
      await screen.findByRole("button", { name: "Download the cleaned copy of Aadhaar Act, 2016.pdf" }),
    );
    await expect.poll(() => fetched).toBe("Aadhaar Act, 2016.pdf");
    expect(screen.getByRole("button", { name: "Download Aadhaar Act, 2016.pdf" })).toBeInTheDocument();
  });

  it("has no cleaned copy to download when cleaning wasn't required", async () => {
    renderList([{ ...DOCUMENT, embedding_status: "embedded", cleaning_status: "not_required" }]);
    expect(await screen.findByText("Cleaning not required")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cleaned copy/ })).not.toBeInTheDocument();
  });

  it("offers no cleaned copy of a transcript", async () => {
    renderList([{ ...DOCUMENT, filename: "Day 1.txt", embedding_status: "embedded" }]);
    await screen.findByRole("button", { name: "Download Day 1.txt" });
    expect(screen.queryByRole("button", { name: /clean/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cleaning/)).not.toBeInTheDocument();
  });
});

describe("DocumentList embed button", () => {
  it("embeds a document that isn't embedded yet as soon as it is pressed", async () => {
    const embedded = renderList([DOCUMENT]);
    await userEvent.click(await screen.findByRole("button", { name: "Embed Aadhaar Act, 2016.pdf" }));

    expect(await screen.findByText("Embedding Aadhaar Act, 2016.pdf…")).toBeInTheDocument();
    expect(embedded).toEqual(["Aadhaar Act, 2016.pdf"]);
    expect(await screen.findByText("Embedding…")).toBeInTheDocument();
  });

  it("asks before embedding an embedded document again", async () => {
    const embedded = renderList([{ ...DOCUMENT, embedding_status: "embedded", chunk_count: 76 }]);
    await userEvent.click(await screen.findByRole("button", { name: "Re-embed Aadhaar Act, 2016.pdf" }));
    expect(embedded).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Re-embed" }));
    expect(await screen.findByText("Embedding Aadhaar Act, 2016.pdf…")).toBeInTheDocument();
    expect(embedded).toEqual(["Aadhaar Act, 2016.pdf"]);
  });

  it("embeds a document from an older Embed model straight away, without asking", async () => {
    const embedded = renderList([{ ...DOCUMENT, embedding_status: "outdated", chunk_count: 76 }]);
    expect(await screen.findByText("Older model · embed again")).toBeInTheDocument();
    expect(screen.getByText("1 document needs embedding again")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Embed/Manage → Embed pending" })).toHaveAttribute(
      "href",
      "/cases/c1/embeddings",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Embed Aadhaar Act, 2016.pdf with the current model" }),
    );

    expect(await screen.findByText("Embedding Aadhaar Act, 2016.pdf…")).toBeInTheDocument();
    expect(embedded).toEqual(["Aadhaar Act, 2016.pdf"]);
  });

  it("cleans with the scanner icon, and won't embed a PDF until it is cleaned", async () => {
    let cleaned: unknown = null;
    server.use(
      http.post(`${API}/cases/c1/documents/acts/:filename/cleaning`, async ({ request }) => {
        cleaned = await request.json();
        return HttpResponse.json({ id: "j1", status: "queued" }, { status: 202 });
      }),
    );
    renderList([{ ...DOCUMENT, cleaning_status: "not_done" }]);
    expect(await screen.findByText("Cleaning not done")).toBeInTheDocument();
    const embed = screen.getByRole("button", { name: "Embed Aadhaar Act, 2016.pdf" });
    expect(embed).toHaveAttribute("aria-disabled", "true");
    const summarize = screen.getByRole("button", { name: "Summarize Aadhaar Act, 2016.pdf" });
    expect(summarize).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(screen.getByRole("button", { name: "Clean Aadhaar Act, 2016.pdf" }));
    await expect.poll(() => cleaned).toEqual({});
  });

  it("says which pages were cleaned, and which couldn't be read", async () => {
    renderList([
      {
        ...DOCUMENT,
        embedding_status: "embedded",
        cleaning_status: "cleaned",
        cleaned_pages: [2, 3, 4, 9],
        page_count: 93,
        pages_failed: [5],
        pages_failed_reason: "RECITATION",
        read_model_label: "Gemini 3.5 Flash Lite",
      },
      {
        ...DOCUMENT,
        id: "d2",
        filename: "Scanned order.pdf",
        cleaning_status: "cleaning",
        read_page_done: 12,
        read_page_total: 91,
      },
    ]);
    expect(await screen.findByText("Cleaned · 4 pages")).toBeInTheDocument();
    expect(screen.getByText(/Pages 2–4, 9 of 93 cleaned by Gemini 3.5 Flash Lite/)).toBeInTheDocument();
    expect(
      screen.getByText(/Page 5 couldn't be read \(RECITATION\): kept as it is; clean again to retry/),
    ).toBeInTheDocument();
    expect(screen.getByText("Cleaning… 12/91 pages")).toBeInTheDocument();
  });

  it("shows the document's characters, with no chunk estimate beside the real count", async () => {
    renderList([{ ...DOCUMENT, embedding_status: "embedded", chunk_count: 30, char_count: 48210 }]);
    expect(await screen.findByText("48,210 characters")).toBeInTheDocument();
    expect(screen.queryByText(/chunks at/)).not.toBeInTheDocument();
  });
});

describe("SummaryDialog", () => {
  it("summarises a document with the chosen model and shows the summary, its limit and cost", async () => {
    let sent: unknown = null;
    let summaryCalls = 0;
    server.use(
      http.get(`${API}/cases/c1/documents`, () =>
        HttpResponse.json({ items: [{ ...DOCUMENT, char_count: 1000 }], next_cursor: null }),
      ),
      http.post(`${API}/cases/c1/documents/acts/:filename/summary`, async ({ request, params }) => {
        sent = { filename: params.filename, body: await request.json() };
        summaryCalls += 1;
        return HttpResponse.json({
          filename: "Aadhaar Act, 2016.pdf",
          summary: "The Act provides for Aadhaar numbers.",
          model_label: "Gemini 2.5 Flash Lite",
          document_chars: 1000,
          sent_chars: 1000,
          max_output_tokens: 2048,
          input_tokens: 300,
          output_tokens: 12,
          cost_micro_usd: 1200,
          is_cut_off: false,
          warnings: [],
          part_count: 1,
          thinking_label: "Low",
          prompt: [
            {
              label: "The document",
              messages: [
                { role: "system", content: "You summarise documents from an Indian court case for a judge." },
                { role: "human", content: "DOCUMENT (Aadhaar Act, 2016.pdf): the Act's text" },
              ],
              is_truncated: false,
            },
          ],
        });
      }),
    );
    renderWithClient(
      <MemoryRouter>
        <PreferencesProvider>
          <SnackbarProvider>
            <DocumentList caseId="c1" category="acts" emptyText="No acts yet." />
          </SnackbarProvider>
        </PreferencesProvider>
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Summarize Aadhaar Act, 2016.pdf" }));
    const dialog = await screen.findByRole("dialog", { name: "Summary" });
    expect(await within(dialog).findByText("The Act provides for Aadhaar numbers.")).toBeInTheDocument();
    expect(within(dialog).getByText(/up to 2,048 tokens \(the model's limit\)/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Gemini 2.5 Flash Lite · thinking Low/)).toBeInTheDocument();

    // Prompt: what was sent to the model, then back to the summary.
    await userEvent.click(within(dialog).getByRole("button", { name: "Prompt" }));
    expect(within(dialog).getByText("DOCUMENT (Aadhaar Act, 2016.pdf): the Act's text")).toBeInTheDocument();
    expect(within(dialog).getByText(/The document · instructions/)).toBeInTheDocument();
    expect(within(dialog).queryByText("The Act provides for Aadhaar numbers.")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Summary" }));
    expect(within(dialog).getByText("The Act provides for Aadhaar numbers.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("radio", { name: "Detailed" })).not.toBeInTheDocument();

    // Save: stored as "<document> - Summary.txt" under the original, embedded with the chunking settings.
    let saved: unknown = null;
    server.use(
      http.post(`${API}/cases/c1/documents/acts/:filename/summary/save`, async ({ request }) => {
        saved = await request.json();
        return HttpResponse.json(
          {
            document: {
              ...DOCUMENT,
              filename: "Aadhaar Act, 2016 - Summary.txt",
              summary_of: "Aadhaar Act, 2016.pdf",
            },
            job: {
              id: "j9",
              job_type: "embed_document",
              status: "queued",
              created_at: "2026-12-07T10:00:00Z",
            },
          },
          { status: 202 },
        );
      }),
    );
    expect(within(dialog).queryByRole("button", { name: "Copy" })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("Saved as Aadhaar Act, 2016 - Summary.txt; embedding…"),
    ).toBeInTheDocument();
    expect(saved).toEqual({
      summary: "The Act provides for Aadhaar numbers.",
      model_label: "Gemini 2.5 Flash Lite",
      thinking_label: "Low",
      chunk_size_chars: 2000,
      chunk_overlap_chars: 350,
      // The prompt goes with it, kept for the saved summary's Prompt icon.
      prompt: [
        {
          label: "The document",
          messages: [
            { role: "system", content: "You summarise documents from an Indian court case for a judge." },
            { role: "human", content: "DOCUMENT (Aadhaar Act, 2016.pdf): the Act's text" },
          ],
          is_truncated: false,
        },
      ],
    });
    expect(screen.queryByRole("dialog", { name: "Summary" })).not.toBeInTheDocument();
    // Saving refreshed the list but didn't write (and charge for) a second summary; reopening
    // shows the one already written.
    await userEvent.click(await screen.findByRole("button", { name: "Summarize Aadhaar Act, 2016.pdf" }));
    expect(
      await within(await screen.findByRole("dialog", { name: "Summary" })).findByText(
        "The Act provides for Aadhaar numbers.",
      ),
    ).toBeInTheDocument();
    expect(summaryCalls).toBe(1);
    // Summarize again: a fresh summary is written (and charged).
    await userEvent.click(screen.getByRole("button", { name: "Summarize again" }));
    await expect.poll(() => summaryCalls).toBe(2);
    // The model and Thinking for summary (Low until chosen): no Max Token, no length choice.
    expect(sent).toEqual({
      filename: "Aadhaar Act, 2016.pdf",
      body: { model_id: "gemini-2.5-flash-lite", thinking_level: "Low" },
    });
  });

  it("shows a saved summary under its document when its Summary button is clicked", async () => {
    renderList([
      {
        ...DOCUMENT,
        id: "s",
        filename: "Aadhaar Act, 2016 - Summary.txt",
        summary_of: "Aadhaar Act, 2016.pdf",
      },
      { ...DOCUMENT, id: "x", filename: "Another Act.pdf" },
      DOCUMENT,
    ]);
    await screen.findByText("Another Act.pdf");
    expect(screen.queryByText("Aadhaar Act, 2016 - Summary.txt")).not.toBeInTheDocument(); // hidden at first
    expect(screen.queryByRole("button", { name: /summary of Another Act/ })).not.toBeInTheDocument(); // none saved

    const toggle = screen.getByRole("button", { name: "Show the summary of Aadhaar Act, 2016.pdf" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toMatch(/^Another Act\.pdf/);
    expect(rows[1]).toMatch(/^Aadhaar Act, 2016\.pdf/);
    expect(rows[2]).toMatch(/^SummaryAadhaar Act, 2016 - Summary\.txt/); // straight after, labelled
    expect(
      screen.queryByRole("button", { name: "Summarize Aadhaar Act, 2016 - Summary.txt" }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Hide the summary of Aadhaar Act, 2016.pdf" }));
    expect(screen.queryByText("Aadhaar Act, 2016 - Summary.txt")).not.toBeInTheDocument();
  });
});

describe("a saved summary's Prompt icon", () => {
  it("shows the prompt it was written with", async () => {
    const summary = {
      ...DOCUMENT,
      id: "s1",
      filename: "Aadhaar Act, 2016 - Summary.txt",
      summary_of: DOCUMENT.filename,
      has_prompt: true,
      summary_model_label: "Gemini 3.5 Flash Lite",
      summary_thinking_label: "minimal",
    };
    server.use(
      http.get(`${API}/cases/c1/documents/acts/:filename/prompt`, ({ params }) =>
        HttpResponse.json({
          filename: params.filename,
          calls: [
            {
              label: "The document",
              messages: [
                { role: "system", content: "Write a thorough, section-by-section account." },
                { role: "human", content: "DOCUMENT: Aadhaar Act, 2016.pdf — the Act's text" },
              ],
              is_truncated: false,
            },
          ],
        }),
      ),
    );
    renderList([DOCUMENT, summary]);
    await userEvent.click(
      await screen.findByRole("button", { name: "Show the summary of Aadhaar Act, 2016.pdf" }),
    );
    expect(screen.getByText("By Gemini 3.5 Flash Lite · thinking minimal")).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Prompt for Aadhaar Act, 2016 - Summary.txt" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Prompt" });
    expect(
      await within(dialog).findByText("DOCUMENT: Aadhaar Act, 2016.pdf — the Act's text"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/1 model call, 2 messages/)).toBeInTheDocument();
    // The original document has no Prompt icon.
    expect(
      screen.queryByRole("button", { name: "Prompt for Aadhaar Act, 2016.pdf" }),
    ).not.toBeInTheDocument();
  });
});
