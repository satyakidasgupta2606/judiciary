import { useQuery } from "@tanstack/react-query";
import { usePreferences } from "@/features/preferences/hooks";
import { turnsApi } from "../api";

const formatChars = (count: number) => count.toLocaleString("en-IN");

/** "Material: 24,274 characters in 3 documents — sending everything, chosen automatically (under 25,000)." */
export function MaterialLine({ caseId, categories }: { caseId: string; categories: string[] }) {
  const { materialMode } = usePreferences();
  const material = useQuery({
    queryKey: ["turns", caseId, "material", [...categories].sort()],
    queryFn: ({ signal }) => turnsApi.material(caseId, categories, signal),
    enabled: categories.length > 0,
  });
  const data = material.data;
  if (!categories.length || !data) return null;

  const size = `${formatChars(data.total_chars)} characters in ${data.document_count} document${data.document_count === 1 ? "" : "s"}`;
  const unknown = data.uncounted_count ? ` (${data.uncounted_count} couldn't be measured)` : "";
  let plan: string;
  if (materialMode === "summaries") {
    const missing = data.unsummarized_count
      ? `; ${data.unsummarized_count} without one won't be searched`
      : "";
    plan = data.summary_count
      ? `searching ${data.summary_count} saved summar${data.summary_count === 1 ? "y" : "ies"} for the relevant parts${missing}`
      : "no saved summaries to search: summarize a document and save it, or choose another option";
  } else if (materialMode === "search") {
    plan = "searching for the relevant parts";
  } else if (data.automatic_sends === "all") {
    plan = `sending everything, chosen automatically as it's under ${formatChars(data.send_all_under_chars)}`;
  } else {
    plan = `searching for the relevant parts, chosen automatically as it's over ${formatChars(data.send_all_under_chars)}`;
  }
  return (
    <p className="text-body-medium text-on-surface-variant" aria-live="polite">
      Material: {size}
      {unknown} — {plan}.
    </p>
  );
}
