import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useChunking, usePreferences } from "@/features/preferences/hooks";
import { formatCost } from "@/features/users/format";
import { useUsage, userKeys } from "@/features/users/hooks";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { Markdown } from "@/shared/components/Markdown";
import { Notice } from "@/shared/components/Notice";
import { PromptView } from "@/shared/components/PromptView";
import { promptToText } from "@/shared/lib/prompt";
import { formatNumber } from "@/shared/lib/format";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { documentsApi } from "../api";
import { useInvalidateDocuments } from "../hooks";
import { toPromptParts } from "../summaryPrompt";
import type { Document } from "../types";

const MICRO = 1_000_000;

type SummaryDialogProps = {
  caseId: string;
  document: Document | null;
  onClose: () => void;
  /** After Save: the original's filename, so its summary row can be shown. */
  onSaved?: (filename: string) => void;
};

/** The summarize icon: the document's raw text to the chosen model, written up section by section
 *  (a long document in parts, each with its own budget, under an overview). Save stores it as "<document> - Summary.txt" in the same
 *  folder, embeds it, and lists it under the document. */
export function SummaryDialog({ caseId, document, onClose, onSaved }: SummaryDialogProps) {
  const { modelId, modelLabel, summaryThinkingLevel } = usePreferences();
  const queryClient = useQueryClient();
  const rate = useUsage().data?.usd_to_inr_rate ?? null;
  const summaryKey = [
    "summaries",
    caseId,
    document?.category,
    document?.filename,
    modelId,
    summaryThinkingLevel,
  ];
  const summary = useQuery({
    // Kept for the session: reopening shows the same summary instead of paying again. Not under
    // ["documents", …]: refreshing the document list (after Save, Clean, Embed…) must never
    // write — and charge for — a new summary behind the one just saved.
    queryKey: summaryKey,
    queryFn: ({ signal }) =>
      documentsApi.summarize(
        caseId,
        document?.category ?? "",
        document?.filename ?? "",
        modelId ?? "",
        summaryThinkingLevel,
        signal,
      ),
    enabled: document !== null && Boolean(modelId),
    staleTime: Infinity,
    retry: false,
  });
  const chunking = useChunking();
  const invalidateDocuments = useInvalidateDocuments(caseId);
  const showSnackbar = useSnackbar();
  const data = summary.data;
  const [isShowingPrompt, setIsShowingPrompt] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const promptParts = toPromptParts(data?.prompt ?? []);
  const save = useMutation({
    mutationFn: () =>
      documentsApi.saveSummary(
        caseId,
        document?.category ?? "",
        document?.filename ?? "",
        {
          summary: data?.summary ?? "",
          modelLabel: data?.model_label ?? "",
          thinkingLabel: data?.thinking_label ?? "",
          prompt: data?.prompt ?? [],
        },
        // A summary is text: no pages to read, so no Read Pages model.
        { chunk_size_chars: chunking.chunk_size_chars, chunk_overlap_chars: chunking.chunk_overlap_chars },
      ),
    onSuccess: (saved) => {
      invalidateDocuments();
      showSnackbar(`Saved as ${saved.document.filename}; embedding…`);
      if (document) onSaved?.(document.filename);
      close();
    },
  });

  useEffect(() => {
    if (data) void queryClient.invalidateQueries({ queryKey: userKeys.usage }); // it was charged
  }, [data, queryClient]);

  function close() {
    save.reset();
    setIsShowingPrompt(false);
    setIsCopied(false);
    onClose();
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(promptToText(promptParts));
      setIsCopied(true);
    } catch {
      setIsCopied(false); // the browser refused: the text can still be selected
    }
  }

  return (
    <Dialog
      isOpen={document !== null}
      onClose={close}
      title="Summary"
      subtitle={document?.filename}
      variant="wide"
      actions={
        <>
          {data && isShowingPrompt ? (
            <Button
              variant="text"
              icon={isCopied ? "check" : "contentCopy"}
              onClick={() => void copyPrompt()}
            >
              {isCopied ? "Copied" : "Copy prompt"}
            </Button>
          ) : null}
          {data?.prompt.length ? (
            <Button
              variant="text"
              icon={isShowingPrompt ? "description" : "article"}
              onClick={() => setIsShowingPrompt(!isShowingPrompt)}
            >
              {isShowingPrompt ? "Summary" : "Prompt"}
            </Button>
          ) : null}
          {data || summary.isError ? (
            // Writes a fresh summary (charged again); the one on screen is dropped unless saved.
            <Button
              variant="text"
              icon="refresh"
              disabledReason={save.isPending ? "Saving…" : null}
              onClick={() => {
                setIsShowingPrompt(false);
                void queryClient.resetQueries({ queryKey: summaryKey, exact: true });
              }}
            >
              Summarize again
            </Button>
          ) : null}
          {data ? (
            <Button variant="text" icon="save" isLoading={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          ) : null}
          <Button variant="text" onClick={close}>
            Close
          </Button>
        </>
      }
    >
      {!modelId ? (
        <Notice tone="warning" title="No model chosen">
          Choose a model in Ask AI first; the summary uses the same one.
        </Notice>
      ) : null}
      {summary.isFetching && !data ? (
        <LoadingState label={`Summarising with ${modelLabel || "the chosen model"}…`} />
      ) : null}
      <ErrorNotice error={summary.error} title="Couldn't summarise the document" />
      <ErrorNotice error={save.error} title="Couldn't save the summary" />
      {data && isShowingPrompt ? (
        <PromptView
          parts={promptParts}
          callCount={data.prompt.length}
          isOpen={(index) => index === 1}
          truncatedNote="Very long document text is cut here, for viewing only: the model was sent all of it."
        />
      ) : null}
      {data && !isShowingPrompt ? (
        <div className="flex flex-col gap-3">
          {data.warnings.map((warning) => (
            <Notice key={warning} tone="warning" title={warning} />
          ))}
          <Markdown>{data.summary}</Markdown>
          <p className="text-body-small text-on-surface-variant">
            {data.model_label} · thinking {data.thinking_label} · {formatNumber(data.sent_chars)} characters
            sent as raw text
            {data.part_count > 1 ? `, written up in ${data.part_count} parts` : ""} · up to{" "}
            {formatNumber(data.max_output_tokens)} tokens{data.part_count > 1 ? " a part" : ""} (the
            model&apos;s limit) · {formatNumber(data.input_tokens)} in, {formatNumber(data.output_tokens)} out
            · {formatCost(data.cost_micro_usd / MICRO, rate)}
            {data.is_cut_off ? " · cut off" : ""}
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
