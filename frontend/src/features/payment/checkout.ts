import type { PaymentOrder, PaymentVerify } from "./types";

// Razorpay's own script: allowed by the CSP (script-src / frame-src https://*.razorpay.com).
const CHECKOUT_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

type RazorpayFailure = { error?: { description?: string; reason?: string } };
type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", handler: (failure: RazorpayFailure) => void) => void;
};
type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;
declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

export type CheckoutOutcome =
  { kind: "success"; response: PaymentVerify } | { kind: "failed"; reason: string } | { kind: "closed" };

let scriptPromise: Promise<RazorpayConstructor> | null = null;

function loadCheckoutScript(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  scriptPromise ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay did not load."));
    script.onerror = () => {
      scriptPromise = null; // allow a retry
      reject(new Error("Could not load Razorpay Checkout. Check your connection and try again."));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

/**
 * Open Razorpay Checkout for an order created by the API; resolves when the user is done.
 * Razorpay keeps its window open after a failed attempt so another method can be tried, so a
 * failure only counts if the window is then closed without a success.
 */
export async function openRazorpayCheckout(order: PaymentOrder): Promise<CheckoutOutcome> {
  const Razorpay = await loadCheckoutScript();
  return new Promise<CheckoutOutcome>((resolve) => {
    let lastFailure: string | null = null;
    const checkout = new Razorpay({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill_email ? { email: order.prefill_email } : {},
      handler: (response: PaymentVerify) => resolve({ kind: "success", response }),
      modal: {
        ondismiss: () => resolve(lastFailure ? { kind: "failed", reason: lastFailure } : { kind: "closed" }),
      },
    });
    checkout.on("payment.failed", (failure) => {
      lastFailure = failure.error?.description ?? "Payment failed.";
    });
    checkout.open();
  });
}
