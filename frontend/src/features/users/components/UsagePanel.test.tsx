import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { UsageCall, UsageSummary } from "../types";
import { BalanceCard } from "./BalanceCard";
import { UsagePanel } from "./UsagePanel";

const ANSWER: UsageCall = {
  id: "c1",
  model_label: "Gemini 2.5 Flash",
  kind: "chat",
  input_tokens: 1141,
  output_tokens: 2044,
  thinking_tokens: 1896,
  total_tokens: 3185,
  is_estimated: false,
  is_cut_off: true,
  search_count: 0,
  cost_usd: 0.005455,
  duration_seconds: 8.351,
  created_at: "2026-12-01T00:43:04Z",
};

const EMBEDDING: UsageCall = {
  ...ANSWER,
  id: "c2",
  model_label: "Gemini Embedding",
  kind: "query_embedding",
  input_tokens: 8,
  output_tokens: 0,
  thinking_tokens: 0,
  total_tokens: 8,
  is_estimated: true,
  is_cut_off: false,
  cost_usd: 0.0000012,
  duration_seconds: 1.09,
};

const SUMMARY: UsageSummary = {
  input_tokens: 1149,
  output_tokens: 2044,
  thinking_tokens: 1896,
  total_tokens: 3193,
  call_count: 2,
  search_count: 0,
  cost_usd: 0.0054562,
  balance_usd: 36.5,
  usd_to_inr_rate: 88,
  recent_calls: [ANSWER, EMBEDDING],
};

function serve(summary: UsageSummary) {
  server.use(http.get(`${API}/me/usage`, () => HttpResponse.json(summary)));
}

describe("UsagePanel", () => {
  it("shows thinking totals and each step's tokens, cost in rupees, time and duration", async () => {
    serve(SUMMARY);
    renderWithClient(
      <SnackbarProvider>
        <UsagePanel />
      </SnackbarProvider>,
    );

    expect(await screen.findByText("THINKING")).toBeInTheDocument();
    expect(screen.getByText(/2 call\(s\) since cleared · Charged: ₹0\.48/)).toBeInTheDocument();
    const calls = within(screen.getByRole("list", { name: "Recent calls" })).getAllByRole("listitem");
    expect(calls[0]).toHaveTextContent("Answer (Gemini 2.5 Flash)");
    expect(calls[0]).toHaveTextContent("1,896");
    expect(calls[0]).toHaveTextContent("cut off");
    expect(calls[0]).toHaveTextContent("₹0.48");
    expect(calls[1]).not.toHaveTextContent("≈0");
    expect(calls[0]).toHaveTextContent("8.35s");
    expect(calls[1]).toHaveTextContent("Query embedding (Gemini Embedding)");
    expect(calls[1]).toHaveTextContent("₹0.0001");
  });

  it("falls back to US$ when no rupee rate is set", async () => {
    serve({ ...SUMMARY, usd_to_inr_rate: null });
    renderWithClient(
      <SnackbarProvider>
        <UsagePanel />
      </SnackbarProvider>,
    );
    expect(await screen.findByText(/Charged: \$0\.0055/)).toBeInTheDocument();
    expect(screen.getByText(/Costs are in US\$ until/)).toBeInTheDocument();
  });
});

describe("BalanceCard", () => {
  it("shows the balance in rupees and links to Payment", async () => {
    serve(SUMMARY);
    renderWithClient(
      <MemoryRouter>
        <BalanceCard />
      </MemoryRouter>,
    );
    const link = await screen.findByRole("link", { name: /Your balance ₹3,212\.00/ });
    expect(link).toHaveAttribute("href", "/payment");
  });

  it("asks for a top-up when the balance has run out", async () => {
    serve({ ...SUMMARY, balance_usd: 0 });
    renderWithClient(
      <MemoryRouter>
        <BalanceCard />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Top up to use AI")).toBeInTheDocument();
  });
});
