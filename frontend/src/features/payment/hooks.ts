import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createIdempotencyKey } from "@/shared/lib/api";
import { userKeys } from "@/features/users/hooks";
import { paymentsApi } from "./api";
import { openRazorpayCheckout } from "./checkout";
import type { Payment } from "./types";

export const paymentKeys = {
  all: ["payments"] as const,
  summary: ["payments", "summary"] as const,
  quote: (amountUsd: number) => ["payments", "quote", amountUsd] as const,
  history: ["payments", "history"] as const,
};

export function usePaymentSummary() {
  return useQuery({ queryKey: paymentKeys.summary, queryFn: ({ signal }) => paymentsApi.getSummary(signal) });
}

export function useTopUpQuote(amountUsd: number | null) {
  return useQuery({
    queryKey: paymentKeys.quote(amountUsd ?? 0),
    queryFn: ({ signal }) => paymentsApi.getQuote(amountUsd ?? 0, signal),
    enabled: amountUsd !== null,
    placeholderData: (previous) => previous, // keep the last breakdown while typing
  });
}

export function usePaymentHistory() {
  return useInfiniteQuery({
    queryKey: paymentKeys.history,
    queryFn: ({ pageParam, signal }) => paymentsApi.list(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
}

export type TopUpResult =
  { kind: "paid" | "pending"; payment: Payment } | { kind: "failed"; payment: Payment } | { kind: "closed" };

/**
 * One top-up: create the order (one Idempotency-Key per press, so a retry never makes a second),
 * open Razorpay Checkout, then have the server verify the payment. The server credits the
 * balance; a webhook does too if this page closes before verifying.
 */
export function useTopUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (amountUsd: number): Promise<TopUpResult> => {
      const order = await paymentsApi.create(amountUsd, createIdempotencyKey());
      const outcome = await openRazorpayCheckout(order);
      if (outcome.kind === "closed") return { kind: "closed" };
      if (outcome.kind === "failed")
        return { kind: "failed", payment: await paymentsApi.fail(order.payment.id, outcome.reason) };
      const payment = await paymentsApi.verify(order.payment.id, outcome.response);
      return { kind: payment.status === "paid" ? "paid" : "pending", payment };
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: paymentKeys.all }),
        queryClient.invalidateQueries({ queryKey: userKeys.usage }), // the side panel's balance
      ]),
  });
}
