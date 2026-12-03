import { formatUsd } from "@/features/charges/format";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { usePaymentSummary } from "../hooks";
import { CostsTable } from "./CostsTable";
import { PaymentHistory } from "./PaymentHistory";
import { TopUpCard } from "./TopUpCard";

/** Payment: the balance, what each AI step costs, top-ups through Razorpay, and their history. */
export function PaymentPage() {
  const summary = usePaymentSummary();
  return (
    <div className="flex max-w-6xl flex-col gap-4 pt-4">
      <SectionHeader title="Payment" />
      {summary.isPending ? <LoadingState label="Loading your balance…" /> : null}
      <ErrorNotice
        error={summary.error}
        title="Could not load your balance"
        onRetry={() => void summary.refetch()}
      />
      {summary.data ? (
        <>
          <Card variant="outlined" className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Icon name="payments" className="size-6 self-center text-on-surface-variant" />
            <span className="text-title-large">
              Your balance:{" "}
              <strong className={summary.data.is_blocked ? "text-error" : "text-on-success-container"}>
                {formatUsd(summary.data.balance_usd)}
              </strong>
            </span>
            <span className="text-body-small text-on-surface-variant">
              — one balance for every model, embedding and reranker
            </span>
          </Card>
          {summary.data.is_blocked ? (
            <Notice tone="warning" title="Your balance has run out">
              Ask AI, Analyze Judgement, uploads and Embed are paused until you top up.
            </Notice>
          ) : null}
          <Card variant="outlined" className="flex flex-col gap-3">
            <h2 className="text-label-large tracking-wide text-on-surface-variant uppercase">
              What each AI step costs
            </h2>
            <p className="text-body-medium text-on-surface-variant">
              Every Ask AI question is charged for the chat <strong>Model</strong>, the{" "}
              <strong>Embedding</strong> of your question used to search the case documents, and the{" "}
              <strong>Ranking</strong> of the passages found. Free ones aren&apos;t counted. Prices below are
              the actual prices, deducted from your balance as you use them; the service charge and GST are
              added only when you top up.
            </p>
            <CostsTable costs={summary.data.costs} />
          </Card>
          <TopUpCard summary={summary.data} />
        </>
      ) : null}
      <PaymentHistory />
    </div>
  );
}
