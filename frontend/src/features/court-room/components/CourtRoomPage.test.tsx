import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import type { Hearing } from "@/features/roster/types";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { CourtRoomHearing } from "../types";
import { CourtRoomPage } from "./CourtRoomPage";

const HEARING: Hearing = {
  id: "h1",
  case_id: "wp-c-640-2025",
  case_no: "WP(C) 640/2025",
  court: "Supreme Court",
  petitioner_advocates: ["Prashant Bhushan"],
  respondent_advocates: ["Rakesh Dwivedi"],
  court_no: "1",
  hearing_date: "2026-12-05",
  start_time: "10:30",
  duration_minutes: 30,
  judges: [
    { id: "sk", name: "Surya Kant", is_lead: true },
    { id: "jb", name: "Joymalya Bagchi", is_lead: false },
  ],
  causelist_type: "Regular",
  status: "scheduled",
  rescheduled_to_id: null,
  rescheduled_to_date: null,
  rescheduled_to_time: null,
  rescheduled_from_id: null,
  rescheduled_from_date: null,
  rescheduled_from_time: null,
  reschedule_reason: "",
  created_at: null,
  created_by: null,
};

const DETAIL: CourtRoomHearing = {
  hearing: HEARING,
  case_name: "Association for Democratic Reforms v. Election Commission of India",
  petitioners: "Association for Democratic Reforms",
  respondents: "Election Commission of India",
  key_issues: ["Validity of the special intensive revision", "Documents accepted as proof"],
  case_description: "Challenge to the ECI's revision of electoral rolls in Bihar.",
  petitioner_advocates: ["Prashant Bhushan", "Gopal Sankaranarayanan"],
  respondent_advocates: ["Rakesh Dwivedi"],
  join_token: "Ab3dEfGh1jKlMnOpQrStUv",
  my_judge_ids: ["sk"],
  ended_at: null,
  record_filename: null,
  live_dictation_model_label: null,
  retrieval: {
    material_mode: "auto",
    chunk_count: 8,
    search_type: "similarity",
    mmr_variety: 50,
    rerank_model_id: null,
    max_output_tokens: 2048,
    document_source: "cleaned",
  },
  attendance: [
    { name: "Surya Kant", side: "bench", joined_at: "2026-12-05T04:50:00.000Z" },
    { name: "Prashant Bhushan", side: "petitioner", joined_at: "2026-12-05T04:55:00.000Z" },
  ],
};

const DOCUMENT = {
  id: "d",
  category: "orders",
  filename: "Order 1.pdf",
  uploaded_at: null,
  embedding_status: "embedded",
  chunk_count: 3,
  char_count: 1200,
  embedding_error: null,
  source: "upload",
};

function renderPage(today: object, { hasPreferences = false } = {}) {
  server.use(
    http.get(`${API}/court-room/today`, () => HttpResponse.json(today)),
    http.get(`${API}/court-room/hearings/h1`, () => HttpResponse.json(DETAIL)),
    http.get(`${API}/join/Ab3dEfGh1jKlMnOpQrStUv/folders`, () =>
      HttpResponse.json([
        { name: "orders", label: "Orders", is_custom: false },
        { name: "eci", label: "ECI", is_custom: true },
      ]),
    ),
    http.get(`${API}/join/Ab3dEfGh1jKlMnOpQrStUv/documents`, ({ request }) => {
      const category = new URL(request.url).searchParams.get("category");
      const filename = category === "orders" ? "Order 1.pdf" : "ECI reply.pdf";
      return HttpResponse.json([{ ...DOCUMENT, category, filename }]);
    }),
    http.get(`${API}/join/Ab3dEfGh1jKlMnOpQrStUv/messages`, () => HttpResponse.json([])),
    http.get(`${API}/join/Ab3dEfGh1jKlMnOpQrStUv/arguments`, () =>
      HttpResponse.json({ items: [], ended_at: null, record_filename: null }),
    ),
  );
  renderWithClient(
    hasPreferences ? (
      <PreferencesProvider>
        <CourtRoomPage />
      </PreferencesProvider>
    ) : (
      <CourtRoomPage />
    ),
  );
}

describe("CourtRoomPage", () => {
  it("shows the Retrieval settings after the advocates and saves them on the hearing", async () => {
    localStorage.clear();
    localStorage.setItem("judiciary.chunk_count", "12"); // chosen on Ask AI: the same setting
    let saved: unknown = null;
    server.use(
      http.put(`${API}/court-room/hearings/h1/retrieval`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        saved = body;
        return HttpResponse.json(body);
      }),
    );
    renderPage(
      { date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [HEARING] },
      { hasPreferences: true },
    );
    await userEvent.click(await screen.findByRole("button", { name: /WP\(C\) 640\/2025/ }));
    const dialog = await screen.findByRole("dialog", { name: "WP(C) 640/2025" });
    const settings = await within(dialog).findByRole("region", { name: "Retrieval settings" });
    const advocates = within(dialog).getByRole("region", { name: "Respondent's Advocates" });
    const argumentsBox = within(dialog).getByRole("region", { name: "Arguments" });
    const isBefore = (first: Node, second: Node) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(isBefore(advocates, settings) && isBefore(settings, argumentsBox)).toBe(true);
    expect(
      within(settings).getByText(/Automatic · 12 chunks · Similarity · No re-ranking · 2,048 tokens/),
    ).toBeInTheDocument();
    await waitFor(() => expect(saved).toEqual({ ...DETAIL.retrieval, chunk_count: 12 }));
    expect(
      await within(settings).findByText(
        /The AI answers everyone's questions in this hearing with these settings/,
      ),
    ).toBeInTheDocument();
  });

  it("lists today's hearings and opens one with the join link, the case and the advocates", async () => {
    const user = userEvent.setup(); // provides the clipboard
    renderPage({ date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [HEARING] });
    await user.click(await screen.findByRole("button", { name: /WP\(C\) 640\/2025/ }));
    const dialog = await screen.findByRole("dialog", { name: "WP(C) 640/2025" });

    const link = await within(dialog).findByRole("textbox", { name: "Link to join" });
    expect(link).toHaveValue(`${window.location.origin}/join/Ab3dEfGh1jKlMnOpQrStUv`);
    await user.click(within(dialog).getByRole("button", { name: "Copy" }));
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/join/Ab3dEfGh1jKlMnOpQrStUv`,
    );

    // The case name under the number; the parties are under Case Details, not here.
    expect(
      within(dialog).getByText("Association for Democratic Reforms v. Election Commission of India"),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("Association for Democratic Reforms")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Election Commission of India")).not.toBeInTheDocument();
    const petitioners = within(dialog).getByRole("region", { name: "Petitioner's Advocates" });
    const chips = within(petitioners).getAllByRole("listitem");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      expect.stringMatching(/^Prashant Bhushan · Joined /),
      "Gopal Sankaranarayanan(not joined)",
    ]);
    // The hearing in bold under the case name; no Case Number row.
    expect(within(dialog).getByText(/^Supreme Court · Court No 1 · .* · Regular$/)).toHaveClass("font-bold");
    expect(within(dialog).queryByText("Case Number")).not.toBeInTheDocument();
    const bench = within(dialog).getByRole("region", { name: "Bench" });
    expect(
      within(bench)
        .getAllByRole("listitem")
        .map((chip) => chip.textContent),
    ).toEqual([expect.stringMatching(/^Surya Kant \(Lead, You\) · Joined /), "Joymalya Bagchi(not joined)"]);
    expect(within(bench).getAllByRole("listitem")[0]).toHaveClass("ring-primary"); // you, picked out
    expect(within(dialog).getByRole("region", { name: "Respondent's Advocates" })).toHaveTextContent(
      "Rakesh Dwivedi",
    );
    expect(within(dialog).getByText("Bench: 1 of 2 joined · Advocates: 1 of 3 joined")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Case Details" }));
    const details = await screen.findByRole("dialog", { name: "Case Details · WP(C) 640/2025" });
    expect(within(details).getByRole("region", { name: "Petitioner" })).toHaveTextContent(
      "Association for Democratic Reforms",
    );
    expect(within(details).getByRole("region", { name: "Respondent" })).toHaveTextContent(
      "Election Commission of India",
    );
    expect(
      within(within(details).getByRole("region", { name: "Key Issues" })).getAllByRole("listitem"),
    ).toHaveLength(2);
    expect(within(details).getByRole("region", { name: "Description" })).toHaveTextContent(
      "Challenge to the ECI's revision of electoral rolls in Bihar.",
    );
  });

  it("lets the Lead Judge end the hearing, merging the arguments into Court Proceedings", async () => {
    const user = userEvent.setup();
    const ended = {
      ended_at: "2026-12-05T06:00:00Z",
      record_filename: "Court Room arguments 2026-12-05 10.30 Court 1.txt",
    };
    let isEnded = false;
    renderPage({ date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [HEARING] });
    server.use(
      http.get(`${API}/court-room/hearings/h1`, () =>
        HttpResponse.json(isEnded ? { ...DETAIL, ...ended } : DETAIL),
      ),
      http.get(`${API}/join/Ab3dEfGh1jKlMnOpQrStUv/arguments`, () =>
        HttpResponse.json(
          isEnded ? { items: [], ...ended } : { items: [], ended_at: null, record_filename: null },
        ),
      ),
      http.post(`${API}/court-room/hearings/h1/end`, () => {
        isEnded = true;
        return HttpResponse.json({ items: [], ...ended });
      }),
    );
    await user.click(await screen.findByRole("button", { name: /WP\(C\) 640\/2025/ }));
    const dialog = await screen.findByRole("dialog", { name: "WP(C) 640/2025" });
    await user.click(await within(dialog).findByRole("button", { name: "End hearing" }));
    const confirm = await screen.findByRole("dialog", { name: "End this hearing?" });
    await user.click(within(confirm).getByRole("button", { name: "End hearing" }));

    expect(await within(dialog).findByText(/^Hearing ended at/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/“Court Room arguments 2026-12-05 10.30 Court 1.txt”/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: "Link to join" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: "Ask about the case" })).not.toBeInTheDocument();
    expect(within(dialog).getByText("The hearing has ended; nothing was asked.")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).queryByRole("button", { name: "End hearing" })).not.toBeInTheDocument(),
    );
  });

  it("tells someone who isn't set up as a judge how to be", async () => {
    renderPage({ date: "2026-12-05", judge_names: [], hearings: [] });
    expect(await screen.findByText("You're not set up as a judge")).toBeInTheDocument();
  });

  it("says when there's nothing to hear today", async () => {
    renderPage({ date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [] });
    expect(await screen.findByText("No hearings today where you are the Lead Judge.")).toBeInTheDocument();
  });

  it("lists the case's documents from the chosen folders, all to start", async () => {
    const user = userEvent.setup();
    renderPage({ date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [HEARING] });
    await user.click(await screen.findByRole("button", { name: /WP\(C\) 640\/2025/ }));
    const dialog = await screen.findByRole("dialog", { name: "WP(C) 640/2025" });
    const documents = await within(dialog).findByRole("list", { name: "Case documents" });
    expect(await within(documents).findByText("ECI reply.pdf")).toBeInTheDocument();
    expect(within(documents).getByText("Order 1.pdf")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Open Order 1.pdf" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Remove ECI" }));
    expect(within(documents).queryByText("ECI reply.pdf")).not.toBeInTheDocument();
    expect(within(documents).getByText("Order 1.pdf")).toBeInTheDocument();
  });
});
