import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { Payment, PaymentSummary, TopUpQuote } from "../types";
import { PaymentPage } from "./PaymentPage";

const SUMMARY: PaymentSummary = {
  balance_usd: 36.5,
  is_blocked: false,
  is_configured: true,
  top_up: { min: 1, max: 1000, default: 5 },
  costs: [
    {
      model_id: "gemini-2.5-flash-lite",
      label: "Gemini 2.5 Flash Lite",
      model_type: "chat",
      billing: "per_token",
      input_usd_per_million_tokens: 0.1,
      input_audio_usd_per_million_tokens: null,
      input_video_usd_per_million_tokens: null,
      output_audio_usd_per_million_tokens: null,
      output_usd_per_million_tokens: 0.4,
      price_usd: null,
      search_count: null,
      is_free: false,
      choosable_in: "model_picker",
      is_in_use: false,
    },
    {
      model_id: "cohere-rerank-3.5",
      label: "Cohere Rerank 3.5",
      model_type: "rerank",
      billing: "per_search",
      input_usd_per_million_tokens: null,
      input_audio_usd_per_million_tokens: null,
      input_video_usd_per_million_tokens: null,
      output_audio_usd_per_million_tokens: null,
      output_usd_per_million_tokens: null,
      price_usd: 2,
      search_count: 1000,
      is_free: false,
      choosable_in: "rank_passages_with",
      is_in_use: false,
    },
  ],
};

const QUOTE: TopUpQuote = {
  top_up_usd: 5,
  service_charge_percent: 10,
  service_charge_usd: 0.5,
  gst_base_usd: 5.5,
  gst_percent: 18,
  gst_usd: 0.99,
  total_usd: 6.49,
  total_inr: 571.12,
  usd_to_inr_rate: 88,
  effective_date: "2000-01-01",
};

const PAYMENT: Payment = {
  id: "pay0000000000000001",
  status: "created",
  amount_usd: 5,
  service_charge_usd: 0.5,
  gst_usd: 0.99,
  total_usd: 6.49,
  total_inr: 571.12,
  usd_to_inr_rate: 88,
  razorpay_order_id: "order_0001",
  razorpay_payment_id: null,
  failure_reason: null,
  created_at: "2026-12-01T05:00:00Z",
  paid_at: null,
};

function renderPage(summary: PaymentSummary = SUMMARY) {
  server.use(
    http.get(`${API}/payments/summary`, () => HttpResponse.json(summary)),
    http.get(`${API}/payments/quote`, () => HttpResponse.json(QUOTE)),
    http.get(`${API}/payments`, () => HttpResponse.json({ items: [PAYMENT], next_cursor: null })),
  );
  renderWithClient(
    <SnackbarProvider>
      <PaymentPage />
    </SnackbarProvider>,
  );
}

afterEach(() => {
  delete window.Razorpay;
});

describe("PaymentPage", () => {
  it("shows the balance, prices and the rupee total when it opens", async () => {
    renderPage();
    expect(await screen.findByText("$36.50")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "What each AI step costs" });
    expect(
      within(table).getByText("$0.10 per 1M input tokens · $0.40 per 1M output tokens"),
    ).toBeInTheDocument();
    expect(within(table).getByText("$2.00 per 1,000 searches")).toBeInTheDocument();
    expect(await screen.findByText("GST (18%, on amount + service charge)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay ₹571.12" })).toBeInTheDocument();
    expect(screen.getByText("Not completed")).toBeInTheDocument();
  });

  it("opens Razorpay Checkout and verifies the payment when Pay is pressed", async () => {
    let verified: unknown = null;
    let checkoutOptions: Record<string, unknown> = {};
    window.Razorpay = class {
      constructor(options: Record<string, unknown>) {
        checkoutOptions = options;
      }
      on() {}
      open() {
        (checkoutOptions.handler as (response: object) => void)({
          razorpay_order_id: "order_0001",
          razorpay_payment_id: "pay_0001",
          razorpay_signature: "signature",
        });
      }
    };
    server.use(
      http.post(`${API}/payments`, () =>
        HttpResponse.json(
          {
            payment: PAYMENT,
            key_id: "rzp_test_key",
            order_id: "order_0001",
            amount_paise: 57112,
            currency: "INR",
            name: "Assistance to Judges/Lawyers",
            description: "Balance top-up of $5.00",
            prefill_email: "judge@court.in",
          },
          { status: 201 },
        ),
      ),
      http.post(`${API}/payments/:paymentId/verify`, async ({ request }) => {
        verified = await request.json();
        return HttpResponse.json({ ...PAYMENT, status: "paid", razorpay_payment_id: "pay_0001" });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Pay ₹571.12" }));

    await vi.waitFor(() =>
      expect(verified).toEqual(expect.objectContaining({ razorpay_payment_id: "pay_0001" })),
    );
    expect(checkoutOptions).toEqual(
      expect.objectContaining({ key: "rzp_test_key", order_id: "order_0001", amount: 57112 }),
    );
    expect(await screen.findByText("$5.00 added to your balance")).toBeInTheDocument();
  });

  it("explains why Pay is unavailable when payments are not set up", async () => {
    renderPage({ ...SUMMARY, is_configured: false });
    const pay = await screen.findByRole("button", { name: /Pay/ });
    expect(pay).toHaveAccessibleDescription("Payments are not set up on the server yet.");
  });
});
