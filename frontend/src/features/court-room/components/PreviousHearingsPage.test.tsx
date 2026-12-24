import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { PreviousHearingsPage } from "./PreviousHearingsPage";

const HEARING = {
  id: "h1",
  case_id: "wp-c-640-2025",
  case_no: "W.P.(C) No. 640/2025 PIL-W",
  causelist_type: "Miscellaneous",
  court: "Supreme Court",
  court_no: "2",
  hearing_date: "2026-12-18",
  start_time: "10:30",
  duration_minutes: 30,
};

describe("PreviousHearingsPage", () => {
  it("lists earlier hearings not ended, and the Lead Judge ends one after confirming", async () => {
    let isEnded = false;
    server.use(
      http.get(`${API}/me`, () => HttpResponse.json({ id: "u1", email: "dhulia@court.in", is_admin: false })),
      http.get(`${API}/court-room/previous`, () =>
        HttpResponse.json({ judge_names: ["Sudhanshu Dhulia"], hearings: isEnded ? [] : [HEARING] }),
      ),
      http.post(`${API}/court-room/hearings/h1/end`, () => {
        isEnded = true;
        return HttpResponse.json({
          items: [],
          ended_at: "2026-12-23T05:00:00Z",
          record_filename: "Hearing 18-12-2026.txt",
        });
      }),
    );
    renderWithClient(
      <SnackbarProvider>
        <PreviousHearingsPage />
      </SnackbarProvider>,
    );
    const list = await screen.findByRole("list", { name: "Previous hearings" });
    expect(within(list).getByText("W.P.(C) No. 640/2025 PIL-W")).toBeInTheDocument();
    expect(within(list).getByText("Court No 2 · Miscellaneous")).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: "End hearing" }));
    const confirm = await screen.findByRole("dialog", { name: "End this hearing?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "End hearing" }));
    expect(
      await screen.findByText(/Ended: filed in Court Proceedings as “Hearing 18-12-2026.txt”/),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Every earlier hearing where you are the Lead Judge has been ended."),
    ).toBeInTheDocument();
  });
});
