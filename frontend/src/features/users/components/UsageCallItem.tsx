import { Icon } from "@/shared/components/Icon";
import { formatDateTime, formatNumber } from "@/shared/lib/format";
import { describeStep, formatClockTime, formatCost, formatSeconds } from "../format";
import type { UsageCall } from "../types";

/** One AI step: what ran, its tokens (or searches), its cost, and when and how long. */
export function UsageCallItem({ call, usdToInrRate }: { call: UsageCall; usdToInrRate: number | null }) {
  const estimated = (count: number) => (call.is_estimated && count > 0 ? "≈" : "");
  const isSearchBilled = call.search_count > 0 && call.total_tokens === 0;
  return (
    <li className="flex flex-col gap-1 rounded-medium bg-surface-container-highest px-3 py-2 text-body-small">
      <span className="truncate text-label-large text-primary" title={describeStep(call)}>
        {describeStep(call)}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        {isSearchBilled ? (
          <span>
            {formatNumber(call.search_count)} search{call.search_count === 1 ? "" : "es"}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1" title="Input tokens">
              <Icon name="uploadFile" className="size-4 text-on-surface-variant" />
              {estimated(call.input_tokens)}
              {formatNumber(call.input_tokens)}
            </span>
            <span className="flex items-center gap-1" title="Output tokens, thinking included">
              <Icon name="download" className="size-4 text-on-surface-variant" />
              {estimated(call.output_tokens)}
              {formatNumber(call.output_tokens)}
              {call.thinking_tokens ? (
                <span className="flex items-center gap-0.5 text-on-surface-variant" title="Thinking tokens">
                  (<Icon name="psychology" className="size-4" />
                  {formatNumber(call.thinking_tokens)})
                </span>
              ) : null}
            </span>
            <span title="Total tokens">
              Σ {estimated(call.total_tokens)}
              {formatNumber(call.total_tokens)}
            </span>
          </>
        )}
        {call.is_cut_off ? (
          <span className="flex items-center gap-1 text-error" title="Reached its output limit: cut off">
            <Icon name="warning" className="size-4" />
            cut off
          </span>
        ) : null}
        <span title="Taken off your balance">{formatCost(call.cost_usd, usdToInrRate)}</span>
        <span className="ml-auto text-on-surface-variant" title={formatDateTime(call.created_at)}>
          {formatClockTime(call.created_at)}
          {call.duration_seconds !== null ? ` • ${formatSeconds(call.duration_seconds)}` : ""}
        </span>
      </span>
    </li>
  );
}
