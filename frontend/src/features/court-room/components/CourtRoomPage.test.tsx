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
  cross_exam: null,
  petitioners: "Association for Democratic Reforms",
  respondents: "Election Commission of India",
  key_issues: ["Validity of the special intensive revision", "Documents accepted as proof"],
  case_description: "Challenge to the ECI's revision of electoral rolls in Bihar.",
  petitioner_advocates: ["Prashant Bhushan", "Gopal Sankaranarayanan"],
  respondent_advocates: ["Rakesh Dwivedi"],
  join_token: "Ab3dEfGh1jKlMnOpQrStUv",
  my_judge_ids: ["sk"],
  ended_at: null,
  floor: null,
  record_filename: null,
  live_dictation_model_label: null,
  live_voice_model_label: null,
  advocate_photos: {},
  judge_photos: {},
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
  it("opens the Retrieval settings with Settings beside Case Details and saves them on the hearing", async () => {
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
    const isBefore = (first: Node, second: Node) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    // A bar at the top, like the hearing page: Hearing, the Lead Judge's name (then email, Sign out).
    const top = (await within(dialog).findByText("Surya Kant", { selector: "span.text-primary" })).closest(
      "p",
    );
    expect(top).toHaveTextContent(/^Hearing\s*Surya Kant$/);
    expect(isBefore(top as Node, within(dialog).getByRole("heading", { name: "WP(C) 640/2025" }))).toBe(true);
    const caseDetails = within(dialog).getByRole("button", { name: "Case Details" });
    const settingsButton = within(dialog).getByRole("button", { name: "Settings" });
    expect(isBefore(caseDetails, settingsButton)).toBe(true);
    // Order, at the far right after Link, opens the order in a pop-up.
    const orderButton = within(dialog).getByRole("button", { name: "Order" });
    expect(isBefore(within(dialog).getByRole("button", { name: "Link" }), orderButton)).toBe(true);
    expect(within(dialog).queryByRole("region", { name: "Order" })).not.toBeInTheDocument();
    await userEvent.click(orderButton);
    const orderPopup = await screen.findByRole("dialog", { name: "Order" });
    expect(within(orderPopup).getByText("No order written yet")).toBeInTheDocument();
    expect(within(orderPopup).getByRole("region", { name: "Human judge" })).toBeInTheDocument();
    expect(within(orderPopup).getByRole("region", { name: "AI judge" })).toBeInTheDocument();
    await userEvent.click(within(orderPopup).getByRole("button", { name: "Close" }));
    await userEvent.click(settingsButton);
    const popup = await screen.findByRole("dialog", { name: "Settings" });
    const settings = within(popup).getByRole("region", { name: "Retrieval settings" });
    // Judges don't argue: their Arguments section only lists the advocates' arguments.
    const argumentsSection = within(dialog).getByRole("region", { name: "Arguments" });
    expect(within(argumentsSection).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(argumentsSection).getByRole("button", { name: /^Chime is/ })).toBeInTheDocument();
    expect(
      within(popup).getByText(/Automatic · 12 chunks · Similarity · No re-ranking · 2,048 tokens/),
    ).toBeInTheDocument();
    await waitFor(() => expect(saved).toEqual({ ...DETAIL.retrieval, chunk_count: 12 }));
    expect(
      await within(settings).findByText(/The AI answers your questions in this hearing with these settings/),
    ).toBeInTheDocument();
  });

  it("lists today's hearings and opens one with the join link, the case and the advocates", async () => {
    const user = userEvent.setup(); // provides the clipboard
    renderPage({ date: "2026-12-05", judge_names: ["Surya Kant"], hearings: [HEARING] });
    await user.click(await screen.findByRole("button", { name: /WP\(C\) 640\/2025/ }));
    const dialog = await screen.findByRole("dialog", { name: "WP(C) 640/2025" });

    // Link, right of Settings, opens the join link in a pop-up.
    const settingsButton = await within(dialog).findByRole("button", { name: "Settings" });
    const linkButton = within(dialog).getByRole("button", { name: "Link" });
    expect(
      Boolean(settingsButton.compareDocumentPosition(linkButton) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(within(dialog).queryByRole("textbox", { name: "Link to join" })).not.toBeInTheDocument();
    await user.click(linkButton);
    const linkPopup = await screen.findByRole("dialog", { name: "Link to join" });
    const link = within(linkPopup).getByRole("textbox", { name: "Link to join" });
    expect(link).toHaveValue(`${window.location.origin}/join/Ab3dEfGh1jKlMnOpQrStUv`);
    await user.click(within(linkPopup).getByRole("button", { name: "Copy" }));
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/join/Ab3dEfGh1jKlMnOpQrStUv`,
    );
    await user.click(within(linkPopup).getByRole("button", { name: "Close" }));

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
    expect(within(bench).getAllByRole("listitem").at(0)?.firstElementChild).toHaveClass("ring-primary"); // you
    expect(within(bench).queryAllByRole("button")).toEqual([]); // judges aren't called on

    // An advocate who hasn't joined can't be called on.
    const absent = within(dialog).getByRole("button", { name: /^Rakesh Dwivedi/ });
    expect(absent).toHaveAttribute("aria-disabled", "true");
    expect(absent).toHaveAttribute(
      "title",
      "Rakesh Dwivedi hasn't joined yet: you can call on them once they join",
    );
    await user.click(absent);
    expect(screen.queryByRole("dialog", { name: "Call on Rakesh Dwivedi" })).not.toBeInTheDocument();

    // Clicking an advocate opens Call on, with a time limit; their page highlights their name.
    const sent: unknown[] = [];
    const endsAt = new Date(Date.now() + 5 * 60_000).toISOString();
    server.use(
      http.put(`${API}/court-room/hearings/h1/floor`, async ({ request }) => {
        const body = (await request.json()) as {
          name: string | null;
          time_limit_minutes?: number | null;
          add_minutes?: number | null;
        };
        sent.push(body);
        if (!body.name) return HttpResponse.json(null);
        const isMore = Boolean(body.add_minutes);
        return HttpResponse.json({
          name: body.name,
          side: "petitioner",
          called_at: "2026-12-05T05:10:00Z",
          time_limit_minutes: isMore ? 7 : (body.time_limit_minutes ?? null),
          ends_at: isMore ? new Date(Date.now() + 7 * 60_000).toISOString() : endsAt,
        });
      }),
    );
    await user.click(within(petitioners).getByRole("button", { name: /^Prashant Bhushan/ }));
    const callOn = await screen.findByRole("dialog", { name: "Call on Prashant Bhushan" });
    await user.selectOptions(within(callOn).getByRole("combobox", { name: "Time limit" }), "5");
    await user.click(within(callOn).getByRole("button", { name: "Call on" }));
    await expect.poll(() => sent.at(-1)).toEqual({ name: "Prashant Bhushan", time_limit_minutes: 5 });
    const called = await within(petitioners).findByRole("button", { pressed: true });
    expect(called).toHaveTextContent(/Prashant Bhushan.*[45]:\d\d/); // the time left, on the chip
    expect(screen.queryByRole("dialog", { name: "Call on Prashant Bhushan" })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/^Called on: Prashant Bhushan/)).toBeInTheDocument();

    // Clicking them again: more time, or end the call.
    await user.click(called);
    const floor = await screen.findByRole("dialog", { name: "Prashant Bhushan has the floor" });
    expect(within(floor).getByText(/[45]:\d\d left \(5 min given\)/)).toBeInTheDocument();
    await user.click(within(floor).getByRole("button", { name: "+2 min" }));
    await expect.poll(() => sent.at(-1)).toEqual({ name: "Prashant Bhushan", add_minutes: 2 });
    expect(await within(floor).findByText(/\(7 min given\)/)).toBeInTheDocument();
    await user.click(within(floor).getByRole("button", { name: "End the call" }));
    await expect.poll(() => sent.at(-1)).toEqual({ name: null });
    await waitFor(() => expect(within(petitioners).queryByRole("button", { pressed: true })).toBeNull());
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
    expect(within(dialog).queryByRole("button", { name: "Link" })).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("textbox", { name: "Your question or comment" }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText("No questions from the judges yet.")).toBeInTheDocument();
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
