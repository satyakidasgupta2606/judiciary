import type { TopUpExample } from "./types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const rate = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 });

export function formatUsd(amount: number): string {
  return usd.format(amount);
}

export function formatInr(amount: number): string {
  return inr.format(amount);
}

/** "₹88" or "₹88.25": the rate as typed, without forced decimals. */
export function formatRate(value: number): string {
  return `₹${rate.format(value)}`;
}

/** The worked example's parts, for the sentence under the schedule. */
export function describeTopUp(example: TopUpExample) {
  return {
    topUp: formatUsd(example.top_up_usd),
    serviceCharge: formatUsd(example.service_charge_usd),
    gst: formatUsd(example.gst_usd),
    gstBase: formatUsd(example.gst_base_usd),
    total: formatUsd(example.total_usd),
    totalInr: formatInr(example.total_inr),
    rate: formatRate(example.usd_to_inr_rate),
  };
}
