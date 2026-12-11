import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { PassagesDialog } from "./PassagesDialog";

const item = (position: number, extra: Record<string, unknown>) => ({
  position,
  category: "court-proceedings",
  filename: `Day ${position}.pdf`,
  text: `Passage ${position} text.`,
  similarity: 0.9 - position / 100,
  mmr_order: null,
  rerank_score: null,
  citation_number: null,
  ...extra,
});

const PASSAGES = {
  search_type: "mmr",
  mmr_variety: 40,
  rerank_model_label: "Cohere Rerank",
  material_sent: "search",
  rank_warning: null,
  items: [
    item(1, { mmr_order: 1, rerank_score: 0.42, citation_number: 2 }),
    item(2, {}),
    item(3, { mmr_order: 2, rerank_score: 0.97, citation_number: 1 }),
  ],
};

describe("PassagesDialog", () => {
  it("lists every passage with similarity, MMR pick and rank, and opens its text", async () => {
    const user = userEvent.setup();
    server.use(http.get(`${API}/cases/c1/turns/t1/passages`, () => HttpResponse.json(PASSAGES)));
    renderWithClient(<PassagesDialog caseId="c1" turnId="t1" onClose={() => undefined} />);
    expect(
      await screen.findByText(
        "3 passages found by MMR, variety 40%, ranked by Cohere Rerank; 2 sent to the model.",
      ),
    ).toBeInTheDocument();
    const [header, first, second, third] = screen.getAllByRole("row");
    if (!header || !first || !second || !third) throw new Error("expected 4 rows");
    expect(within(header).getByText("MMR pick")).toBeInTheDocument();
    expect(within(header).getByText("Rank")).toBeInTheDocument();
    expect(within(first).getByText("0.890")).toBeInTheDocument();
    expect(within(first).getByText("[2]")).toBeInTheDocument();
    expect(within(third).getByText("0.970")).toBeInTheDocument();

    await user.click(second);
    expect(screen.getByText("Passage 2 text.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sent only" }));
    expect(screen.getAllByRole("row")).toHaveLength(3); // header + the 2 sent
  });

  it("says why ranking failed", async () => {
    const warning =
      "Ranking failed: Gemini 2.5 Flash Lite is no longer available from Google, or its Model Id is wrong — update its Model Id in Master → Models. Passages were kept in search order.";
    server.use(
      http.get(`${API}/cases/c1/turns/t2/passages`, () =>
        HttpResponse.json({ ...PASSAGES, rank_warning: warning }),
      ),
    );
    renderWithClient(<PassagesDialog caseId="c1" turnId="t2" onClose={() => undefined} />);
    expect(await screen.findByText(warning)).toBeInTheDocument();
  });

  it("explains that older answers have no passages", async () => {
    server.use(
      http.get(`${API}/cases/c1/turns/old/passages`, () =>
        HttpResponse.json(
          { code: "passages_not_saved", message: "The passages weren't kept for this answer." },
          { status: 404 },
        ),
      ),
    );
    renderWithClient(<PassagesDialog caseId="c1" turnId="old" onClose={() => undefined} />);
    expect(await screen.findByText(/weren't kept for this answer/)).toBeInTheDocument();
  });
});
