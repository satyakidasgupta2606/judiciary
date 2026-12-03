import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { ModelDetail } from "../types";
import { ThinkingLevelsPage } from "./ThinkingLevelsPage";

function model(overrides: Partial<ModelDetail>): ModelDetail {
  return {
    id: "gemini-3-7-flash",
    label: "Gemini 3.7 Flash",
    model_type: "chat",
    is_reasoning_model: true,
    provider_model_id: "google_genai:gemini-3.7-flash",
    provider: "google_genai",
    is_enabled: true,
    is_available: true,
    billing: "per_token",
    pricing: [],
    current_rate: null,
    search_pricing: [],
    current_search_rate: null,
    thinking: {
      parameter: "thinking_level",
      levels: [
        { name: "Low", value: "low" },
        { name: "High", value: "high" },
      ],
      updated_by: "admin@example.com",
      updated_at: "2026-11-29T10:00:00Z",
    },
    updated_at: "2026-11-29T10:00:00Z",
    ...overrides,
  };
}

const MODELS = [
  model({}),
  model({ id: "gpt-4-1", label: "GPT-4.1", is_reasoning_model: false, provider: "openai" }),
];

function renderPage() {
  server.use(
    http.get(`${API}/me`, () =>
      HttpResponse.json({ id: "u1", email: "admin@example.com", full_name: "A", role: null, is_admin: true }),
    ),
    http.get(`${API}/models`, () => HttpResponse.json(MODELS)),
  );
  renderWithClient(
    <SnackbarProvider>
      <ThinkingLevelsPage />
    </SnackbarProvider>,
  );
}

describe("ThinkingLevelsPage", () => {
  it("lists only reasoning models when the page opens", async () => {
    renderPage();
    const select = await screen.findByRole("combobox", { name: "Model" });
    const options = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Gemini 3.7 Flash — 2 level(s)"]);
    expect(screen.getByText(/last saved by admin@example.com/)).toBeInTheDocument();
  });

  it("saves the levels sorted by Order when Save is pressed", async () => {
    let body: unknown = null;
    server.use(
      http.put(`${API}/models/gemini-3-7-flash/thinking-levels`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(MODELS[0]);
      }),
    );
    renderPage();
    const save = await screen.findByRole("button", { name: "Save" });
    expect(save).toHaveAccessibleDescription("Nothing has changed yet.");

    await userEvent.click(screen.getByRole("button", { name: "Add level" }));
    const names = screen.getAllByRole("textbox", { name: "Level name" });
    const values = screen.getAllByRole("textbox", { name: "Value sent" });
    await userEvent.type(names.at(-1) as HTMLElement, "Minimal");
    await userEvent.type(values.at(-1) as HTMLElement, "minimal");
    const order = screen.getAllByRole("spinbutton", { name: "Order" }).at(-1) as HTMLElement;
    await userEvent.clear(order);
    await userEvent.type(order, "0");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() =>
      expect(body).toEqual({
        parameter: "thinking_level",
        levels: [
          { name: "Minimal", value: "minimal" },
          { name: "Low", value: "low" },
          { name: "High", value: "high" },
        ],
      }),
    );
  });

  it("refuses to save when two levels have the same name", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Add level" }));
    await userEvent.type(screen.getAllByRole("textbox", { name: "Level name" }).at(-1) as HTMLElement, "low");
    await userEvent.type(screen.getAllByRole("textbox", { name: "Value sent" }).at(-1) as HTMLElement, "x");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Two levels have the same name.");
  });
});
