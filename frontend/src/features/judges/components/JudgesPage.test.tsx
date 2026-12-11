import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { Judge } from "../types";
import { JudgesPage } from "./JudgesPage";

const ADMIN = { id: "u1", email: "admin@example.com", full_name: "A", role: null, is_admin: true };
const CJI: Judge = {
  id: "surya-kant-supreme-court",
  name: "Surya Kant",
  court: "Supreme Court",
  date_of_birth: "1962-02-10",
  date_of_appointment: "2019-05-24",
  date_of_retirement: "2027-02-09",
  about: "",
  is_chief_justice: true,
  email: "surya.kant@sci.gov.in",
  created_at: null,
  updated_at: null,
};

function renderPage(sent: { method: string; body: unknown }[]) {
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(ADMIN)),
    http.get(`${API}/judges`, () => HttpResponse.json([CJI])),
    http.post(`${API}/judges`, async ({ request }) => {
      const body = await request.json();
      sent.push({ method: "POST", body });
      return HttpResponse.json({ ...CJI, ...(body as object), id: "new" }, { status: 201 });
    }),
    http.put(`${API}/judges/:id`, async ({ request }) => {
      const body = await request.json();
      sent.push({ method: "PUT", body });
      return HttpResponse.json({ ...CJI, ...(body as object) });
    }),
  );
  renderWithClient(
    <SnackbarProvider>
      <JudgesPage />
    </SnackbarProvider>,
  );
}

describe("JudgesPage", () => {
  it("adds a judge with every field, checking the dates run in order first", async () => {
    const sent: { method: string; body: unknown }[] = [];
    renderPage(sent);
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "Joymalya Bagchi");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Court" }), "High Court");
    await userEvent.type(screen.getByLabelText("Date of Birth"), "03/10/1966");
    await userEvent.type(screen.getByLabelText("Date of Appointment"), "01/01/1960");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("Must be after the Date of Birth.")).toBeInTheDocument();
    expect(sent).toEqual([]);

    await userEvent.clear(screen.getByLabelText("Date of Appointment"));
    await userEvent.type(screen.getByLabelText("Date of Appointment"), "27/06/2011");
    await userEvent.type(
      screen.getByRole("textbox", { name: "About" }),
      "Formerly of the Calcutta High Court.",
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Chief Justice" }));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Joymalya Bagchi added");
    expect(sent[0]).toEqual({
      method: "POST",
      body: {
        name: "Joymalya Bagchi",
        court: "High Court",
        date_of_birth: "1966-10-03",
        date_of_appointment: "2011-06-27",
        date_of_retirement: null,
        about: "Formerly of the Calcutta High Court.",
        is_chief_justice: true,
        email: "",
      },
    });
  });

  it("shows each judge's court, Chief Justice and retirement, and edits from the row", async () => {
    const sent: { method: string; body: unknown }[] = [];
    renderPage(sent);
    expect(await screen.findByText(/Supreme Court · Chief Justice · retires/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit Surya Kant" }));
    expect(screen.getByLabelText("Date of Birth")).toHaveValue("10/02/1962");
    expect(screen.getByRole("checkbox", { name: "Chief Justice" })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "Chief Justice" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Surya Kant saved");
    expect(sent[0]).toMatchObject({ method: "PUT", body: { name: "Surya Kant", is_chief_justice: false } });
  });
});
