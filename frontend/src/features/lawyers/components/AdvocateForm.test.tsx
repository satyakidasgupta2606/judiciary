import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { StatesPage } from "@/features/states/components/StatesPage";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { Lawyer } from "../types";
import { AdvocatesPage } from "./AdvocatesPage";

const ADMIN = { id: "u1", email: "admin@example.com", full_name: "A", role: null, is_admin: true };
const STATES = [
  { id: "delhi", name: "Delhi" },
  { id: "uttar-pradesh", name: "Uttar Pradesh" },
];
const PB: Lawyer = {
  id: "prashant-bhushan",
  name: "Prashant Bhushan",
  aor_code: "1234",
  mobile: "9876543210",
  email: "pb@example.in",
  address: "Noida",
  state: "Uttar Pradesh",
  pin: "201301",
  created_at: null,
  updated_at: null,
  has_photo: false,
  voice: "",
};

function renderAdvocates(sent: { method: string; body: unknown }[]) {
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(ADMIN)),
    http.get(`${API}/states`, () => HttpResponse.json(STATES)),
    http.get(`${API}/lawyers`, () => HttpResponse.json([PB])),
    http.post(`${API}/lawyers`, async ({ request }) => {
      const body = await request.json();
      sent.push({ method: "POST", body });
      return HttpResponse.json({ ...PB, ...(body as object), id: "new" }, { status: 201 });
    }),
    http.put(`${API}/lawyers/:id`, async ({ request }) => {
      const body = await request.json();
      sent.push({ method: "PUT", body });
      return HttpResponse.json({ ...PB, ...(body as object) });
    }),
  );
  renderWithClient(
    <SnackbarProvider>
      <AdvocatesPage />
    </SnackbarProvider>,
  );
}

describe("Advocate form", () => {
  it("checks mobile, email and PIN before sending, and accepts a mobile typed with spaces", async () => {
    const sent: { method: string; body: unknown }[] = [];
    renderAdvocates(sent);
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "Vrinda Grover");
    await userEvent.type(screen.getByRole("textbox", { name: "Mobile No" }), "12345");
    await userEvent.type(screen.getByRole("textbox", { name: "Email" }), "vrinda");
    await userEvent.type(screen.getByRole("textbox", { name: "Pin" }), "0110");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("10 digits starting 6–9, e.g. 98765 43210.")).toBeInTheDocument();
    expect(screen.getByText("Like name@example.com.")).toBeInTheDocument();
    expect(screen.getByText("6 digits, not starting with 0.")).toBeInTheDocument();
    expect(sent).toEqual([]);

    await userEvent.clear(screen.getByRole("textbox", { name: "Mobile No" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Mobile No" }), "98765 43210");
    await userEvent.clear(screen.getByRole("textbox", { name: "Email" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Pin" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "State" }), "Delhi");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Vrinda Grover added");
    expect(sent[0]).toEqual({
      method: "POST",
      body: {
        name: "Vrinda Grover",
        aor_code: "",
        mobile: "9876543210",
        email: "",
        address: "",
        state: "Delhi",
        pin: "",
        voice: "",
      },
    });
  });

  it("edits an advocate from their row", async () => {
    const sent: { method: string; body: unknown }[] = [];
    renderAdvocates(sent);
    expect(await screen.findByText("AOR 1234 · Uttar Pradesh · 9876543210")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit Prashant Bhushan" }));
    expect(screen.getByRole("heading", { name: "Edit Prashant Bhushan" })).toBeInTheDocument();
    const pin = screen.getByRole("textbox", { name: "Pin" });
    expect(pin).toHaveValue("201301");
    await userEvent.clear(pin);
    await userEvent.type(pin, "110001");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Prashant Bhushan saved");
    expect(sent[0]).toMatchObject({ method: "PUT", body: { name: "Prashant Bhushan", pin: "110001" } });
    expect(screen.getByRole("heading", { name: "Add an advocate" })).toBeInTheDocument();
  });
});

describe("StatesPage", () => {
  it("lists the states and deletes one after confirming", async () => {
    let states = STATES;
    server.use(
      http.get(`${API}/me`, () => HttpResponse.json(ADMIN)),
      http.get(`${API}/states`, () => HttpResponse.json(states)),
      http.delete(`${API}/states/:id`, ({ params }) => {
        states = states.filter((state) => state.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithClient(
      <SnackbarProvider>
        <StatesPage />
      </SnackbarProvider>,
    );
    expect(await screen.findByText("2 states")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete Delhi" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("1 state")).toBeInTheDocument();
  });

  it("adds an advocate with a photo (optional), sent once the advocate is added", async () => {
    const sent: { method: string; body: unknown }[] = [];
    const photoCalls: string[] = [];
    renderAdvocates(sent);
    server.use(
      http.put(`${API}/lawyers/:id/photo`, async ({ params, request }) => {
        const file = (await request.formData()).get("photo") as File;
        photoCalls.push(`PUT ${String(params.id)} ${file.type}`);
        return HttpResponse.json({ ...PB, id: String(params.id), has_photo: true });
      }),
    );
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "Vrinda Grover");
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    const picker = screen.getByLabelText("Choose a photo of Vrinda Grover");
    await userEvent.upload(picker, big);
    expect(screen.getByRole("alert")).toHaveTextContent("The photo must be at most 2 MB.");
    await userEvent.upload(picker, new File(["png"], "vrinda.png", { type: "image/png" }));
    // Adjusted within the circle first (drag and zoom), then used.
    const cropper = await screen.findByRole("dialog", { name: "Adjust the photo" });
    expect(within(cropper).getByRole("slider", { name: "Zoom" })).toBeInTheDocument();
    await userEvent.click(within(cropper).getByRole("button", { name: "Use photo" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Adjust the photo" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("img", { name: "Photo of Vrinda Grover" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Vrinda Grover added");
    expect(sent).toHaveLength(1);
    expect(photoCalls).toEqual(["PUT new image/png"]);
  });

  it("chooses the AI voice (a Gemini Live preset) the AI speaks in for the advocate", async () => {
    const sent: { method: string; body: unknown }[] = [];
    renderAdvocates(sent);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Prashant Bhushan" }));
    const voice = screen.getByRole("combobox", { name: "AI voice" });
    expect(voice).toHaveValue("");
    expect(await screen.findByRole("option", { name: "Charon — Informative" })).toBeInTheDocument();
    await userEvent.selectOptions(voice, "Charon");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Prashant Bhushan saved");
    expect(sent[0]).toMatchObject({ method: "PUT", body: { name: "Prashant Bhushan", voice: "Charon" } });
  });
});
