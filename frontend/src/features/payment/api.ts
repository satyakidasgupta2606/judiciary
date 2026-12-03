import { api, encodeSegment } from "@/shared/lib/api";
import type { Payment, PaymentOrder, PaymentPage, PaymentSummary, PaymentVerify, TopUpQuote } from "./types";

export const paymentsApi = {
  getSummary: (signal?: AbortSignal) => api.get<PaymentSummary>("/payments/summary", { signal }),
  getQuote: (amountUsd: number, signal?: AbortSignal) =>
    api.get<TopUpQuote>(`/payments/quote?amount_usd=${encodeURIComponent(amountUsd)}`, { signal }),
  list: (cursor: string | null, signal?: AbortSignal) =>
    api.get<PaymentPage>(`/payments?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {
      signal,
    }),
  create: (amountUsd: number, idempotencyKey: string) =>
    api.post<PaymentOrder>(
      "/payments",
      { amount_usd: amountUsd },
      { headers: { "Idempotency-Key": idempotencyKey } },
    ),
  verify: (paymentId: string, body: PaymentVerify) =>
    api.post<Payment>(`/payments/${encodeSegment(paymentId)}/verify`, body),
  fail: (paymentId: string, reason: string) =>
    api.post<Payment>(`/payments/${encodeSegment(paymentId)}/fail`, { reason }),
};
