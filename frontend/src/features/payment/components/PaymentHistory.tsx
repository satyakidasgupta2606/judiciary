import { formatInr, formatRate, formatUsd } from "@/features/charges/format";
import { Button } from "@/shared/components/Button";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { LoadingState } from "@/shared/components/LoadingState";
import { StatusChip } from "@/shared/components/StatusChip";
import { formatDateTime } from "@/shared/lib/format";
import { usePaymentHistory } from "../hooks";
import type { Payment } from "../types";

const STATUS = {
  paid: { tone: "success", icon: "checkCircle", label: "Added to balance" },
  created: { tone: "neutral", icon: "hourglassTop", label: "Not completed" },
  failed: { tone: "error", icon: "error", label: "Failed" },
} as const;

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-outline-variant py-1.5">
      <dt className="text-on-surface-variant">{label}</dt>
      <dd className="text-right font-medium break-all">{value}</dd>
    </div>
  );
}

function PaymentRow({ payment }: { payment: Payment }) {
  const status = STATUS[payment.status];
  return (
    <ExpansionPanel
      summary={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium">{formatDateTime(payment.created_at)}</span>
          <span className="text-primary">{formatUsd(payment.amount_usd)}</span>
          <span className="ml-auto">
            <StatusChip tone={status.tone} icon={status.icon} label={status.label} />
          </span>
        </span>
      }
    >
      <dl className="text-body-medium">
        <Detail label="Added to your balance" value={formatUsd(payment.amount_usd)} />
        <Detail label="Service charge" value={formatUsd(payment.service_charge_usd)} />
        <Detail label="GST" value={formatUsd(payment.gst_usd)} />
        <Detail label="Total" value={formatUsd(payment.total_usd)} />
        <Detail
          label="Charged"
          value={`${formatInr(payment.total_inr)} at ${formatRate(payment.usd_to_inr_rate)} per US$`}
        />
        {payment.paid_at ? <Detail label="Paid" value={formatDateTime(payment.paid_at)} /> : null}
        {payment.failure_reason ? <Detail label="Reason" value={payment.failure_reason} /> : null}
        <Detail label="Razorpay order" value={payment.razorpay_order_id} />
        {payment.razorpay_payment_id ? (
          <Detail label="Razorpay payment" value={payment.razorpay_payment_id} />
        ) : null}
      </dl>
    </ExpansionPanel>
  );
}

/** Payment History: every top-up, newest first. */
export function PaymentHistory() {
  const history = usePaymentHistory();
  const payments = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section aria-labelledby="payment-history-title" className="flex flex-col gap-3">
      <h2 id="payment-history-title" className="text-title-large">
        Payment History
      </h2>
      {history.isPending ? <LoadingState label="Loading payments…" /> : null}
      <ErrorNotice
        error={history.error}
        title="Could not load your payments"
        onRetry={() => void history.refetch()}
      />
      {history.isSuccess && !payments.length ? <EmptyState>No top-ups yet.</EmptyState> : null}
      <ul className="flex flex-col gap-2">
        {payments.map((payment) => (
          <li key={payment.id}>
            <PaymentRow payment={payment} />
          </li>
        ))}
      </ul>
      {history.hasNextPage ? (
        <div>
          <Button
            variant="text"
            isLoading={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </section>
  );
}
