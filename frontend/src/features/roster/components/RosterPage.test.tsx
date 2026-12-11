import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { formatLongDate, formatMonth, formatShortDate, formatTime } from "../dates";
import type { Hearing } from "../types";
import { RosterPage } from "./RosterPage";

const JUDGES = [
  { id: "surya-kant-supreme-court", name: "Surya Kant", court: "Supreme Court", is_chief_justice: true },
  {
    id: "joymalya-bagchi-supreme-court",
    name: "Joymalya Bagchi",
    court: "Supreme Court",
    is_chief_justice: false,
  },
  { id: "a-rao-high-court", name: "A. Rao", court: "High Court", is_chief_justice: false },
].map((judge) => ({
  ...judge,
  date_of_birth: null,
  date_of_appointment: null,
  date_of_retirement: null,
  about: "",
  email: "",
  created_at: null,
  updated_at: null,
}));

const CASES = [
  {
    id: "wp-c-640-2025",
    case_number: "WP(C) 640/2025",
    court: "Supreme Court",
    case_name: "Association for Democratic Reforms v. Election Commission of India",
    short_case_name: "SIR",
    petitioners: "ADR",
    petitioner_lawyers: [
      { name: "Prashant Bhushan", is_active: true },
      { name: "Gopal Sankaranarayanan", is_active: false },
    ],
    respondents: "ECI",
    respondent_lawyers: [{ name: "Rakesh Dwivedi", is_active: true }],
    key_issues: [],
    case_description: "",
    updated_at: null,
  },
];

const HEARING: Hearing = {
  id: "h1",
  case_id: "slp-c-1234-2026",
  case_no: "SLP(C) 1234/2026",
  court: "Supreme Court",
  petitioner_advocates: ["Mr. A"],
  respondent_advocates: ["Mr. B"],
  court_no: "1",
  hearing_date: "2026-12-04",
  start_time: "10:30",
  duration_minutes: 45,
  judges: [{ id: "surya-kant-supreme-court", name: "Surya Kant", is_lead: false }],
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

type Sent = { method: string; url: string; body: unknown };

function renderAt(path: string, sent: Sent[], hearings: Hearing[] = [HEARING]) {
  server.use(
    http.get(`${API}/judges`, () => HttpResponse.json(JUDGES)),
    http.get(`${API}/cases/:caseId`, ({ params }) => {
      const found = CASES.find((item) => item.id === params.caseId);
      return found ? HttpResponse.json(found) : new HttpResponse(null, { status: 404 });
    }),
    http.get(`${API}/cases`, ({ request }) => {
      const query = (new URL(request.url).searchParams.get("query") ?? "").toLowerCase();
      const items = CASES.filter((item) => JSON.stringify(item).toLowerCase().includes(query));
      return HttpResponse.json({ items, next_cursor: null });
    }),
    http.get(`${API}/roster`, ({ request }) => {
      const url = new URL(request.url);
      const date = url.searchParams.get("date");
      const month = url.searchParams.get("month");
      const caseId = url.searchParams.get("case_id");
      return HttpResponse.json(
        hearings.filter((h) =>
          caseId
            ? h.case_id === caseId
            : date
              ? h.hearing_date === date
              : h.hearing_date.startsWith(month ?? "-"),
        ),
      );
    }),
    http.post(`${API}/roster`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push({ method: "POST", url: request.url, body });
      return HttpResponse.json({ ...HEARING, ...body, id: "new" }, { status: 201 });
    }),
    http.post(`${API}/roster/:id/reschedule`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push({ method: "POST", url: request.url, body });
      return HttpResponse.json({ ...HEARING, ...body, id: "moved" }, { status: 201 });
    }),
    http.put(`${API}/roster/:id`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push({ method: "PUT", url: request.url, body });
      return HttpResponse.json({ ...HEARING, ...body });
    }),
    http.delete(`${API}/roster/:id`, ({ request }) => {
      sent.push({ method: "DELETE", url: request.url, body: null });
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = createMemoryRouter(
    [
      { path: "/roster", element: <RosterPage /> },
      { path: "/roster/:date", element: <RosterPage /> },
    ],
    { initialEntries: [path] },
  );
  renderWithClient(
    <SnackbarProvider>
      <RouterProvider router={router} />
    </SnackbarProvider>,
  );
  return router;
}

describe("RosterPage", () => {
  it("shows the month with its hearings and opens a date's page on click", async () => {
    const router = renderAt("/roster?month=2026-12", []);
    expect(screen.getByRole("heading", { name: formatMonth("2026-12") })).toBeInTheDocument();
    const day = await screen.findByRole("link", {
      name: (name) => name.startsWith(formatLongDate("2026-12-04")) && name.endsWith("1 scheduled"),
    });
    expect(within(day).getByText(/SLP\(C\) 1234\/2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: formatMonth("2027-01") })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await userEvent.click(
      await screen.findByRole("link", {
        name: (name) => name.startsWith(formatLongDate("2026-12-04")) && name.endsWith("1 scheduled"),
      }),
    );
    expect(router.state.location.pathname).toBe("/roster/2026-12-04");
  });

  it("schedules a saved case: picked by search, with its court and advocates read-only", async () => {
    const sent: Sent[] = [];
    renderAt("/roster/2026-12-07", sent, []);
    expect(screen.getByRole("heading", { name: formatLongDate("2026-12-07") })).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Court No" }), "3");
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(screen.getByText("Pick the case.")).toBeInTheDocument();
    expect(screen.getByText("Pick at least one judge.")).toBeInTheDocument();
    expect(sent).toEqual([]);

    await userEvent.type(screen.getByRole("combobox", { name: "Case No" }), "bhushan");
    await userEvent.click(await screen.findByRole("option", { name: /WP\(C\) 640\/2025/ }));
    expect(screen.getByRole("combobox", { name: "Case No" })).toHaveValue("WP(C) 640/2025");
    // Shown from the case, not editable; inactive advocates left out.
    const fromCase = screen.getByRole("region", { name: "From the case" });
    expect(within(fromCase).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(fromCase).getByText("Supreme Court")).toBeInTheDocument();
    expect(within(fromCase).getByText("Prashant Bhushan")).toBeInTheDocument();
    expect(within(fromCase).getByText("Rakesh Dwivedi")).toBeInTheDocument();

    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Causelist Type" }),
      "Review/Curative",
    );
    fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: "14:00" } });
    await userEvent.clear(screen.getByRole("spinbutton", { name: "Duration (minutes)" }));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Duration (minutes)" }), "90");
    await userEvent.click(screen.getByRole("combobox", { name: "Judges" }));
    // Only the case's court, by name alone.
    expect(screen.queryByRole("option", { name: /A\. Rao/ })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("option", { name: "Surya Kant" }));
    await userEvent.click(await screen.findByRole("option", { name: "Joymalya Bagchi" }));
    await userEvent.click(screen.getByRole("button", { name: "Make Joymalya Bagchi the Lead Judge" }));
    expect(screen.getByRole("button", { name: "Joymalya Bagchi is the Lead Judge" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await screen.findByText(/scheduled at/);
    expect(sent[0]?.body).toEqual({
      case_id: "wp-c-640-2025",
      court_no: "3",
      hearing_date: "2026-12-07",
      start_time: "14:00",
      duration_minutes: 90,
      judge_ids: ["surya-kant-supreme-court", "joymalya-bagchi-supreme-court"],
      lead_judge_id: "joymalya-bagchi-supreme-court",
      causelist_type: "Review/Curative",
    });
  });

  it("reschedules to a new date, and deletes", async () => {
    const sent: Sent[] = [];
    renderAt("/roster/2026-12-04", sent);
    await userEvent.click(await screen.findByRole("button", { name: "Reschedule SLP(C) 1234/2026" }));
    const dialog = screen.getByRole("dialog", { name: "Reschedule" });
    const newDate = within(dialog).getByRole("textbox", { name: "New date" });
    expect(newDate).toHaveValue("04/12/2026"); // carried forward from the hearing
    expect(within(dialog).getByLabelText(/^New time/)).toHaveValue("10:30");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reschedule" }));
    expect(within(dialog).getByText("Pick a different date or time.")).toBeInTheDocument();
    await userEvent.clear(newDate);
    await userEvent.type(newDate, "11012027");
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Reason (optional)" }),
      "Bench not sitting",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Reschedule" }));
    await screen.findByText(/rescheduled to/);
    expect(sent[0]).toMatchObject({
      url: `${API}/roster/h1/reschedule`,
      body: { hearing_date: "2027-01-11", start_time: "10:30", reason: "Bench not sitting" },
    });

    await userEvent.click(screen.getByRole("button", { name: "Delete SLP(C) 1234/2026" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("SLP(C) 1234/2026 deleted");
    expect(sent[1]).toMatchObject({ method: "DELETE", url: `${API}/roster/h1` });
  });

  it("lists each hearing with its court and the advocates on both sides", async () => {
    renderAt("/roster/2026-12-04", []);
    expect(await screen.findByText("Supreme Court · Court No 1")).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" && element.textContent === "Petitioner: Mr. A · Respondent: Mr. B",
      ),
    ).toBeInTheDocument();
  });

  it("hides a rescheduled hearing; the new one says where it came from", async () => {
    renderAt(
      "/roster/2026-12-04",
      [],
      [
        {
          ...HEARING,
          status: "rescheduled",
          rescheduled_to_date: "2027-01-11",
          rescheduled_to_time: "11:00",
        },
        {
          ...HEARING,
          id: "h2",
          case_no: "CA 77/2025",
          rescheduled_from_date: "2026-11-27",
          rescheduled_from_time: "10:30",
        },
      ],
    );
    expect(await screen.findByText("1 scheduled")).toBeInTheDocument();
    expect(screen.queryByText("SLP(C) 1234/2026")).not.toBeInTheDocument();
    expect(
      screen.getByText(`Rescheduled from ${formatShortDate("2026-11-27")}, ${formatTime("10:30")}`),
    ).toBeInTheDocument();
  });

  it("searches by case no and lists every hearing of the case, with its date", async () => {
    const ofCase = { ...HEARING, case_id: "wp-c-640-2025", case_no: "WP(C) 640/2025" };
    const router = renderAt(
      "/roster?month=2026-12",
      [],
      [
        {
          ...ofCase,
          id: "a",
          hearing_date: "2026-12-04",
          status: "rescheduled",
          rescheduled_to_date: "2027-01-11",
        },
        {
          ...ofCase,
          id: "b",
          hearing_date: "2027-01-11",
          rescheduled_from_date: "2026-12-04",
          rescheduled_from_time: "10:30",
        },
        { ...HEARING, id: "other", hearing_date: "2026-12-05" },
      ],
    );
    await userEvent.type(screen.getByRole("combobox", { name: "Search by Case No" }), "640");
    await userEvent.click(await screen.findByRole("option", { name: /WP\(C\) 640\/2025/ }));
    expect(router.state.location.search).toBe("?case=wp-c-640-2025");
    expect(await screen.findByText("1 hearing of WP(C) 640/2025 · 1 coming up")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: formatShortDate("2027-01-11") })).toHaveAttribute(
      "href",
      "/roster/2027-01-11",
    );
    expect(screen.queryByRole("link", { name: formatShortDate("2026-12-04") })).not.toBeInTheDocument();
    expect(screen.queryByText(/SLP\(C\) 1234\/2026/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear Search by Case No" }));
    expect(router.state.location.search).toBe("");
    expect(screen.getByRole("grid", { name: "Roster" })).toBeInTheDocument();
  });

  it("edits a hearing in a dialog: court no, time, duration, bench and cause list", async () => {
    const sent: Sent[] = [];
    renderAt("/roster/2026-12-04", sent);
    await userEvent.click(await screen.findByRole("button", { name: "Edit SLP(C) 1234/2026" }));
    const dialog = screen.getByRole("dialog", { name: "Edit hearing" });
    expect(within(dialog).queryByRole("combobox", { name: "Case No" })).not.toBeInTheDocument();
    const courtNo = within(dialog).getByRole("textbox", { name: "Court No" });
    expect(courtNo).toHaveValue("1");
    await userEvent.clear(courtNo);
    await userEvent.type(courtNo, "3");
    await userEvent.selectOptions(
      within(dialog).getByRole("combobox", { name: "Causelist Type" }),
      "Chamber",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("SLP(C) 1234/2026 saved");
    expect(sent[0]).toMatchObject({
      method: "PUT",
      url: `${API}/roster/h1`,
      body: {
        court_no: "3",
        start_time: "10:30",
        duration_minutes: 45,
        judge_ids: ["surya-kant-supreme-court"],
        lead_judge_id: null,
        causelist_type: "Chamber",
      },
    });
  });

  it("shows the Lead Judge first, marked, on the hearing", async () => {
    renderAt(
      "/roster/2026-12-04",
      [],
      [
        {
          ...HEARING,
          judges: [
            { id: "joymalya-bagchi-supreme-court", name: "Joymalya Bagchi", is_lead: true },
            { id: "surya-kant-supreme-court", name: "Surya Kant", is_lead: false },
          ],
        },
      ],
    );
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === "P" && element.textContent === "Bench: Joymalya Bagchi (Lead), Surya Kant",
      ),
    ).toBeInTheDocument();
  });
});
