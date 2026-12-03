import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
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
  header: null,
  hearing_date: null,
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
    <SnackbarProvider>
      <DocumentList caseId="c1" category="acts" emptyText="No acts yet." />
    </SnackbarProvider>,
  );
  return embedded;
}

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
    await userEvent.click(
      screen.getByRole("button", { name: "Embed Aadhaar Act, 2016.pdf with the current model" }),
    );

    expect(await screen.findByText("Embedding Aadhaar Act, 2016.pdf…")).toBeInTheDocument();
    expect(embedded).toEqual(["Aadhaar Act, 2016.pdf"]);
  });
});
