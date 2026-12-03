import { useDeferredValue, useState } from "react";
import { formatInr, formatRate, formatUsd } from "@/features/charges/format";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Notice } from "@/shared/components/Notice";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useTopUp, useTopUpQuote } from "../hooks";
import type { PaymentSummary } from "../types";

function Row({ label, value, isTotal = false }: { label: string; value: string; isTotal?: boolean }) {
  return (
    <div
      className={
        isTotal
          ? "flex justify-between py-2 text-title-medium"
          : "flex justify-between border-b border-outline-variant py-2 text-body-medium"
      }
    >
      <dt className={isTotal ? "" : "text-on-surface-variant"}>{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

/** Top up: the amount, its service charge, GST and rupee total, and Pay (Razorpay Checkout). */
export function TopUpCard({ summary }: { summary: PaymentSummary }) {
  const range = summary.top_up;
  const [amountText, setAmountText] = useState(String(range.default));
  const amount = Number(amountText);
  const isAmountValid =
    amountText.trim() !== "" && Number.isFinite(amount) && amount >= range.min && amount <= range.max;
  // Ask for the breakdown once typing pauses, not on every keystroke.
  const quotedAmount = useDeferredValue(isAmountValid ? Math.round(amount * 100) / 100 : null);
  const quote = useTopUpQuote(quotedAmount);
  const topUp = useTopUp();
  const showSnackbar = useSnackbar();
  const shown = isAmountValid ? quote.data : undefined;

  const payDisabledReason = !summary.is_configured
    ? "Payments are not set up on the server yet."
    : !isAmountValid
      ? `Enter an amount from ${formatUsd(range.min)} to ${formatUsd(range.max)}.`
      : !shown || quote.isFetching
        ? "Working out the total…"
        : null;

  function pay() {
    topUp.mutate(Math.round(amount * 100) / 100, {
      onSuccess: (result) => {
        if (result.kind === "paid")
          showSnackbar(`${formatUsd(result.payment.amount_usd)} added to your balance`);
        if (result.kind === "pending")
          showSnackbar("Payment received. It is added to your balance as soon as Razorpay confirms it.");
      },
    });
  }

  const result = topUp.data;
  return (
    <Card variant="outlined" className="flex flex-col gap-3">
      <TextField
        label="Top up (US$)"
        type="number"
        inputMode="decimal"
        min={range.min}
        max={range.max}
        step="0.01"
        value={amountText}
        supportingText={`From ${formatUsd(range.min)} to ${formatUsd(range.max)}.`}
        error={
          amountText.trim() !== "" && !isAmountValid
            ? `Enter an amount from ${formatUsd(range.min)} to ${formatUsd(range.max)}.`
            : undefined
        }
        onChange={(event) => setAmountText(event.target.value)}
      />
      <ErrorNotice error={quote.error} title="Could not work out the total" />
      {shown ? (
        <>
          <dl aria-live="polite">
            <Row label="Added to your balance" value={formatUsd(shown.top_up_usd)} />
            <Row
              label={`Service charge (${shown.service_charge_percent}%)`}
              value={formatUsd(shown.service_charge_usd)}
            />
            <Row
              label={`GST (${shown.gst_percent}%, on amount + service charge)`}
              value={formatUsd(shown.gst_usd)}
            />
            <Row label="Total" value={formatUsd(shown.total_usd)} isTotal />
          </dl>
          <p className="text-body-small text-on-surface-variant">
            Charged in Indian Rupees: <strong>{formatInr(shown.total_inr)}</strong> at{" "}
            {formatRate(shown.usd_to_inr_rate)} per US$. Pay by UPI, card, net banking or wallet.
          </p>
        </>
      ) : null}
      {result?.kind === "failed" ? (
        <Notice tone="error" title="Payment failed">
          {result.payment.failure_reason ?? "Razorpay could not take the payment."} Nothing was added to your
          balance.
        </Notice>
      ) : null}
      <ErrorNotice error={topUp.error} title="Could not start the payment" />
      <div>
        <Button icon="payments" isLoading={topUp.isPending} disabledReason={payDisabledReason} onClick={pay}>
          {shown ? `Pay ${formatInr(shown.total_inr)}` : "Pay"}
        </Button>
      </div>
    </Card>
  );
}
