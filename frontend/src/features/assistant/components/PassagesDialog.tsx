import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { useFolderLabel } from "@/features/documents/hooks";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { FilterChip } from "@/shared/components/FilterChip";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { cn } from "@/shared/lib/cn";
import { formatNumber } from "@/shared/lib/format";
import { turnsApi } from "../api";
import type { TurnPassages } from "../types";

const formatScore = (score: number | null | undefined) => (score == null ? "—" : score.toFixed(3));

/** One line on how the passages were found and picked. */
function describeSearch(data: TurnPassages): string {
  const found = `${formatNumber(data.items.length)} passages`;
  const sent = data.items.filter((item) => item.citation_number != null).length;
  if (data.material_sent === "all") return `Everything was sent (no search): ${found}.`;
  const search = data.search_type === "mmr" ? `MMR, variety ${data.mmr_variety ?? 0}%` : "similarity";
  const ranked = data.rerank_model_label ? `, ranked by ${data.rerank_model_label}` : "";
  const where = data.material_sent === "summaries" ? " in the saved summaries" : "";
  return `${found} found${where} by ${search}${ranked}; ${formatNumber(sent)} sent to the model.`;
}

/** Where the passages come from: an Ask AI answer, or an AI argument in a hearing. */
export type PassagesSource = {
  queryKey: readonly unknown[];
  load: (signal: AbortSignal) => Promise<TurnPassages>;
};

/** Ask AI -> Passages: every passage the search found for one answer, in search order,
 *  with its similarity, MMR pick and rank score, and its [n] if it was sent. */
export function PassagesDialog({
  caseId,
  turnId,
  onClose,
}: {
  caseId: string;
  turnId: string | null;
  onClose: () => void;
}) {
  const getFolderLabel = useFolderLabel(caseId);
  return (
    <PassagesSourceDialog
      source={
        turnId === null
          ? null
          : {
              queryKey: ["turns", caseId, turnId, "passages"],
              load: (signal) => turnsApi.getPassages(caseId, turnId, signal),
            }
      }
      getFolderLabel={getFolderLabel}
      onClose={onClose}
    />
  );
}

/** Every passage the search found, with its scores; open while `source` is set. */
export function PassagesSourceDialog({
  source,
  getFolderLabel,
  onClose,
}: {
  source: PassagesSource | null;
  getFolderLabel: (name: string) => string;
  onClose: () => void;
}) {
  const passages = useQuery({
    queryKey: source?.queryKey ?? ["passages", "none"],
    queryFn: ({ signal }) => (source ? source.load(signal) : Promise.reject(new Error("No passages"))),
    enabled: source !== null,
    staleTime: Infinity, // a past search never changes
  });
  const [isSentOnly, setIsSentOnly] = useState(false);
  const [openPosition, setOpenPosition] = useState<number | null>(null);
  const data = passages.data;
  const isMmr = data?.search_type === "mmr";
  const hasRank = Boolean(data?.rerank_model_label);
  const items = (data?.items ?? []).filter((item) => !isSentOnly || item.citation_number != null);
  const columnCount = 4 + (isMmr ? 1 : 0) + (hasRank ? 1 : 0);

  return (
    <Dialog
      isOpen={source !== null}
      onClose={() => {
        setOpenPosition(null);
        onClose();
      }}
      title="Passages found"
      variant="wide"
      actions={
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      }
    >
      {passages.isPending ? <LoadingState label="Loading the passages…" /> : null}
      <ErrorNotice error={passages.error} title="Couldn't load the passages" />
      {data ? (
        <div className="flex flex-col gap-3">
          {data.rank_warning ? <Notice tone="warning" title={data.rank_warning} /> : null}
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex-1">{describeSearch(data)}</p>
            <FilterChip
              label="Sent only"
              isSelected={isSentOnly}
              onToggle={() => setIsSentOnly(!isSentOnly)}
            />
          </div>
          <p className="text-body-small text-on-surface-variant">
            Similarity: how close the passage is to the question (1 = same meaning).
            {isMmr ? " MMR pick: the order MMR chose it in, trading similarity for variety." : ""}
            {hasRank ? " Rank: the reranker's relevance score; it decides what is sent." : ""} Click a row to
            read the passage.
          </p>
          <div className="max-h-[60vh] overflow-auto rounded-medium border border-outline-variant">
            <table className="w-full border-collapse text-body-small">
              <thead className="sticky top-0 bg-surface-container-high text-left text-label-medium">
                <tr>
                  <th className="w-px px-3 py-2">#</th>
                  <th className="w-full px-3 py-2">Document</th>
                  <th className="w-px px-3 py-2 text-right whitespace-nowrap">Similarity</th>
                  {isMmr ? <th className="w-px px-3 py-2 text-right whitespace-nowrap">MMR pick</th> : null}
                  {hasRank ? <th className="w-px px-3 py-2 text-right whitespace-nowrap">Rank</th> : null}
                  <th className="w-px px-3 py-2 text-right whitespace-nowrap">Sent</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isOpen = openPosition === item.position;
                  const isSent = item.citation_number != null;
                  return (
                    <Fragment key={item.position}>
                      <tr
                        className={cn(
                          "state-layer cursor-pointer border-t border-outline-variant",
                          isSent && "bg-secondary-container text-on-secondary-container",
                        )}
                        aria-expanded={isOpen}
                        tabIndex={0}
                        onClick={() => setOpenPosition(isOpen ? null : item.position)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter" && event.key !== " ") return;
                          event.preventDefault();
                          setOpenPosition(isOpen ? null : item.position);
                        }}
                      >
                        <td className="w-px px-3 py-2 tabular-nums">{item.position}</td>
                        <td className="max-w-0 px-3 py-2">
                          <span className="flex items-center gap-1">
                            <Icon
                              name="keyboardArrowDown"
                              className={cn("size-4 shrink-0", isOpen ? "rotate-180" : "")}
                            />
                            <span className="truncate" title={item.filename}>
                              {getFolderLabel(item.category)} — {item.filename}
                            </span>
                          </span>
                        </td>
                        <td className="w-px px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {formatScore(item.similarity)}
                        </td>
                        {isMmr ? (
                          <td className="w-px px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            {item.mmr_order ?? "—"}
                          </td>
                        ) : null}
                        {hasRank ? (
                          <td className="w-px px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            {formatScore(item.rerank_score)}
                          </td>
                        ) : null}
                        <td className="w-px px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {isSent ? `[${item.citation_number}]` : "—"}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className="bg-surface-container-low">
                          <td colSpan={columnCount} className="px-3 py-2">
                            <p className="whitespace-pre-wrap text-on-surface">{item.text}</p>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
