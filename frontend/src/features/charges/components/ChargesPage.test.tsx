import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { Charges } from "../types";
import { ChargesPage } from "./ChargesPage";

const CHARGES: Charges = {
  rows: [
    {
      service_charge_percent: 10,
      gst_percent: 18,
      usd_to_inr_rate: 88,
      effective_date: "2000-01-01",
      is_locked: true,
      is_in_effect: true,
    },
  ],
  today: "2026-11-30",
  in_effect_example: {
    top_up_usd: 5,
    service_charge_percent: 10,
    service_charge_usd: 0.5,
    gst_percent: 18,
    gst_base_usd: 5.5,
    gst_usd: 0.99,
    total_usd: 6.49,
    total_inr: 571.12,
    usd_to_inr_rate: 88,
    effective_date: "2000-01-01",
  },
  updated_by: "e@e.com",
  updated_at: "2026-10-20T04:26:00Z",
};

function renderPage() {
  server.use(
    http.get(`${API}/me`, () =>
      HttpResponse.json({ id: "u1", email: "e@e.com", full_name: "A", role: null, is_admin: true }),
    ),
    http.get(`${API}/charges`, () => HttpResponse.json(CHARGES)),
  );
  renderWithClient(
    <SnackbarProvider>
      <ChargesPage />
    </SnackbarProvider>,
  );
}

describe("ChargesPage", () => {
  it("shows the row in effect locked with the worked example when the page opens", async () => {
    renderPage();
    const rate = await screen.findByRole("spinbutton", { name: "US$ → ₹ rate" });
    expect(rate).toBeDisabled();
    expect(screen.getByText("In effect")).toBeInTheDocument();
    expect(screen.getByText(/Locked: Already in effect/)).toBeInTheDocument();
    expect(screen.getByText("$6.49")).toBeInTheDocument();
    expect(screen.getByText(/₹571\.12 at ₹88 per US\$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAccessibleDescription(
      "Nothing has changed yet.",
    );
  });

  it("sends the locked row unchanged plus a new row starting tomorrow when a row is added and saved", async () => {
    let body: unknown = null;
    server.use(
      http.put(`${API}/charges`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(CHARGES);
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Add row" }));
    const rates = screen.getAllByRole("spinbutton", { name: "US$ → ₹ rate" });
    await userEvent.clear(rates.at(-1) as HTMLElement);
    await userEvent.type(rates.at(-1) as HTMLElement, "90");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() =>
      expect(body).toEqual({
        rows: [
          { service_charge_percent: 10, gst_percent: 18, usd_to_inr_rate: 88, effective_date: "2000-01-01" },
          { service_charge_percent: 10, gst_percent: 18, usd_to_inr_rate: 90, effective_date: "2026-12-01" },
        ],
      }),
    );
  });

  it("refuses to save when a new row starts before today", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Add row" }));
    const dates = screen.getAllByLabelText("Effective Date");
    await userEvent.clear(dates.at(-1) as HTMLElement);
    await userEvent.type(dates.at(-1) as HTMLElement, "01/01/2026");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("must take effect on 30/11/2026 or later");
  });
});
