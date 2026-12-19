import { formatUsd } from "@/features/charges/format";
import type { Cost } from "./types";

// Token prices can be tiny ($0.0375 per 1M): up to 4 decimals, at least 2.
const priceFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export const formatPrice = (amount: number) => priceFormat.format(amount);

/** "$0.30 per 1M input tokens · $2.50 per 1M output tokens", "$2.00 per 1,000 searches" or "Free". */
export function describePrice(cost: Cost): string {
  if (cost.is_free) return "Free";
  if (cost.billing === "per_search" && cost.price_usd !== null && cost.search_count !== null)
    return `${formatUsd(cost.price_usd)} per ${cost.search_count.toLocaleString()} searches`;
  const parts = [];
  if (cost.input_usd_per_million_tokens !== null)
    parts.push(`${formatPrice(cost.input_usd_per_million_tokens)} per 1M input tokens`);
  if (cost.output_usd_per_million_tokens)
    parts.push(`${formatPrice(cost.output_usd_per_million_tokens)} per 1M output tokens`);
  // Live Voice models price sound and pictures apart from text.
  const media: [number | null | undefined, string][] = [
    [cost.input_audio_usd_per_million_tokens, "audio input"],
    [cost.input_video_usd_per_million_tokens, "image/video input"],
    [cost.output_audio_usd_per_million_tokens, "audio output"],
  ];
  for (const [price, what] of media) {
    if (price !== null && price !== undefined) parts.push(`${formatPrice(price)} per 1M ${what} tokens`);
  }
  return parts.join(" · ") || "No current price";
}

export const CHOOSABLE_TEXT: Record<Cost["choosable_in"], string> = {
  model_picker: "Yes — the Model dropdown under Settings in the side panel",
  rank_passages_with: "Yes — “Rank passages with” under Retrieval settings in the side panel",
  fixed: "No — fixed; it's the model the documents were indexed with",
  not_used: "No — not the model the documents were indexed with",
};
