import { formatPrice } from "@/features/payment/format";
import type { UsageCall } from "./types";

// Costs under ₹0.01 get up to 4 decimals (₹0.0067); larger ones 2 (₹0.48).
const smallInr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

const SMALLEST_INR = 0.0001;
const PAISA = 0.01;

/** A cost in rupees at today's rate (Master → Charges), or in US$ when no rate is set. */
export function formatCost(usd: number, usdToInrRate: number | null): string {
  if (usdToInrRate === null) return formatPrice(usd);
  const rupees = usd * usdToInrRate;
  if (rupees > 0 && rupees < SMALLEST_INR) return `<${smallInr.format(SMALLEST_INR)}`;
  return rupees < PAISA ? smallInr.format(rupees) : inr.format(rupees);
}

/** A balance in rupees (2 decimals), or in US$ when no rate is set. */
export function formatBalance(usd: number, usdToInrRate: number | null): string {
  return usdToInrRate === null ? formatPrice(usd) : inr.format(usd * usdToInrRate);
}

/** "06:13:04" in the user's time zone. */
export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : time.format(date);
}

/** "8.35s" */
export const formatSeconds = (seconds: number) => `${seconds.toFixed(2)}s`;

const STEP_NAMES: Record<string, string> = {
  chat: "Answer",
  analysis: "Judgement analysis",
  writ_petition: "Writ petition",
  rerank: "Rank passages",
  query_embedding: "Query embedding",
  summary: "Summary",
  document_embedding: "Document embedding",
  transcription: "Transcription",
  live_dictation: "Live dictation",
  read_pages: "Reading page images",
  embedding: "Embedding", // calls recorded before query and document embedding were told apart
};

/** "Query embedding (Gemini Embedding)" */
export function describeStep(call: UsageCall): string {
  return `${STEP_NAMES[call.kind] ?? call.kind} (${call.model_label})`;
}
