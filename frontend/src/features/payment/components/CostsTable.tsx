import { MODEL_TYPE_LABELS } from "@/features/models/types";
import { usePreferences } from "@/features/preferences/hooks";
import { Icon } from "@/shared/components/Icon";
import { CHOOSABLE_TEXT, describePrice } from "../format";
import type { Cost } from "../types";

function getNow(cost: Cost, modelId: string | null, rerankModelId: string | null): string | null {
  if (cost.model_type === "chat") return cost.model_id === modelId ? "selected" : null;
  if (cost.model_type === "rerank") return cost.model_id === rerankModelId ? "in use" : null;
  return cost.is_in_use ? "in use" : null;
}

/** What each AI step costs: every enabled model at its actual price, and which ones are in use now. */
export function CostsTable({ costs }: { costs: Cost[] }) {
  const { modelId, rerankModelId } = usePreferences();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] border-collapse text-left text-body-medium">
        <caption className="sr-only">What each AI step costs</caption>
        <thead>
          <tr className="border-b border-outline-variant text-label-large text-on-surface-variant">
            <th scope="col" className="py-2 pr-3">
              Type
            </th>
            <th scope="col" className="py-2 pr-3">
              Name
            </th>
            <th scope="col" className="py-2 pr-3">
              Price (actual)
            </th>
            <th scope="col" className="py-2 pr-3">
              Can you choose it?
            </th>
            <th scope="col" className="py-2">
              Now
            </th>
          </tr>
        </thead>
        <tbody>
          {costs.map((cost) => {
            const now = getNow(cost, modelId, rerankModelId);
            return (
              <tr
                key={cost.model_id}
                className={
                  now
                    ? "border-b border-outline-variant bg-success-container/40"
                    : "border-b border-outline-variant"
                }
              >
                <td className="py-2 pr-3">
                  <span className="rounded-small bg-secondary-container px-2 py-0.5 text-label-small text-on-secondary-container">
                    {MODEL_TYPE_LABELS[cost.model_type]}
                  </span>
                </td>
                <td className="py-2 pr-3 font-medium">{cost.label}</td>
                <td className="py-2 pr-3">{describePrice(cost)}</td>
                <td className="py-2 pr-3 text-on-surface-variant">{CHOOSABLE_TEXT[cost.choosable_in]}</td>
                <td className="py-2">
                  {now ? (
                    <span className="flex items-center gap-1 font-medium text-on-success-container">
                      <Icon name="checkCircle" className="size-4" />
                      {now}
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
