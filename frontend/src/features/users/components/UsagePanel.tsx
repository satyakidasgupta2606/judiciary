import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useDeleteUsage, useUsage } from "../hooks";
import { formatCost } from "../format";
import { UsageCallItem } from "./UsageCallItem";
import { UsageStat } from "./UsageStat";

/** Token totals since the log was last cleared, and each recent AI step with its cost. */
export function UsagePanel() {
  const usage = useUsage();
  const deleteUsage = useDeleteUsage();
  const showSnackbar = useSnackbar();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  if (usage.isPending) return <LoadingState label="Loading usage…" />;
  const data = usage.data;
  const rate = data?.usd_to_inr_rate ?? null;
  const hasEstimate = data?.recent_calls.some((call) => call.is_estimated) ?? false;

  return (
    <div className="flex flex-col gap-3">
      <ErrorNotice error={usage.error} title="Usage unavailable" onRetry={() => void usage.refetch()} />
      <div className="grid grid-cols-2 gap-2">
        <UsageStat label="INPUT" icon="uploadFile" value={data?.input_tokens ?? 0} />
        <UsageStat label="OUTPUT" icon="download" value={data?.output_tokens ?? 0} />
        <UsageStat label="THINKING" icon="psychology" value={data?.thinking_tokens ?? 0} />
        <UsageStat label="TOTAL" icon="dataUsage" value={data?.total_tokens ?? 0} />
      </div>
      <p className="text-right text-body-small text-on-surface-variant">
        {data?.call_count ?? 0} call(s) since cleared · Charged: {formatCost(data?.cost_usd ?? 0, rate)}
      </p>
      {data?.recent_calls.length ? (
        <ul aria-label="Recent calls" className="flex max-h-96 flex-col gap-2 overflow-y-auto">
          {data.recent_calls.map((call) => (
            <UsageCallItem key={call.id} call={call} usdToInrRate={rate} />
          ))}
        </ul>
      ) : null}
      <p className="text-body-small text-on-surface-variant">
        Output includes thinking.
        {hasEstimate ? " ≈ estimated (the provider sent no usage data)." : ""}
        {rate === null ? " Costs are in US$ until a US$→₹ rate is set under Master → Charges." : ""}
      </p>
      <Button
        variant="outlined"
        icon="delete"
        isLoading={deleteUsage.isPending}
        onClick={() => setIsConfirmOpen(true)}
      >
        Clear log
      </Button>
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Clear the usage log?"
        confirmLabel="Clear log"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          deleteUsage.mutate(undefined, { onSuccess: () => showSnackbar("Usage log cleared") });
        }}
      >
        The token totals, the amount charged and the list of recent calls are reset. Your balance doesn't
        change. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
