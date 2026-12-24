import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { WitnessesPage } from "./WitnessesPage";

const CASE = { id: "wp-c-640-2025", case_number: "W.P.(C) No. 640/2025 PIL-W" };

function renderPage(sent: unknown[]) {
  server.use(
    http.get(`${API}/states`, () => HttpResponse.json([{ id: "delhi", name: "Delhi" }])),
    http.get(`${API}/cases/${CASE.id}/witnesses`, () => HttpResponse.json([])),
    http.post(`${API}/cases/${CASE.id}/witnesses`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push(body);
      return HttpResponse.json({ ...body, id: "w1" }, { status: 201 });
    }),
  );
  renderWithClient(
    <SnackbarProvider>
      <MemoryRouter initialEntries={["/witnesses"]}>
        <Routes>
          <Route element={<Outlet context={CASE} />}>
            <Route path="/witnesses" element={<WitnessesPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </SnackbarProvider>,
  );
}

describe("WitnessesPage", () => {
  it("adds a witness with several hearing dates and times", async () => {
    const sent: unknown[] = [];
    renderPage(sent);
    expect(await screen.findByText(/Witnesses in W\.P\.\(C\) No\. 640\/2025 PIL-W/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "Ramesh Kumar");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Gender" }), "Male");
    await userEvent.type(screen.getByRole("spinbutton", { name: "Age" }), "45");
    await userEvent.type(screen.getByRole("textbox", { name: "Pin" }), "110001");
    const hearings = screen.getByRole("group", { name: "Hearing Date and Time" });
    await userEvent.type(within(hearings).getByRole("textbox", { name: "Date 1" }), "15012027");
    await userEvent.type(within(hearings).getByLabelText("Time 1"), "10:30");
    // A date without a time is refused.
    await userEvent.click(within(hearings).getByRole("button", { name: "Add a hearing" }));
    await userEvent.type(within(hearings).getByRole("textbox", { name: "Date 2" }), "20012027");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText("Give each hearing both a date and a time, or remove the row."),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);
    await userEvent.type(within(hearings).getByLabelText("Time 2"), "14:00");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Ramesh Kumar added");
    expect(sent).toEqual([
      {
        name: "Ramesh Kumar",
        gender: "Male",
        date_of_birth: null,
        age: 45,
        address: "",
        state: "",
        pin: "110001",
        hearings: [
          { date: "2027-01-15", time: "10:30" },
          { date: "2027-01-20", time: "14:00" },
        ],
      },
    ]);
  });
});
