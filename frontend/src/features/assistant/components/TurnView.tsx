import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Markdown } from "@/shared/components/Markdown";
import { Notice } from "@/shared/components/Notice";
import { formatDateTime, getFirstLine } from "@/shared/lib/format";
import type { Turn } from "../types";
import { QuestionBubble } from "./QuestionBubble";
import { SourcesList } from "./SourcesList";

type TurnViewProps = {
  turn: Turn;
  isDefaultOpen: boolean;
  isDeleting: boolean;
  onDelete: () => void;
  onDownloadPdf: () => Promise<void>;
};

/** A saved question and answer; the answer is collapsed to its first line until opened. */
export function TurnView({ turn, isDefaultOpen, isDeleting, onDelete, onDownloadPdf }: TurnViewProps) {
  const [pdfError, setPdfError] = useState<unknown>(null);
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  return (
    <article className="flex flex-col gap-3" aria-label={`Question asked ${formatDateTime(turn.created_at)}`}>
      <QuestionBubble text={turn.question} askedAt={turn.created_at} />
      <div className="rounded-large rounded-tl-extra-small bg-surface-container">
        <details open={isDefaultOpen} className="group">
          <summary className="state-layer flex min-h-12 cursor-pointer list-none items-center rounded-t-large px-4 py-3 text-title-small focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
            {getFirstLine(turn.answer)}
          </summary>
          <div className="flex flex-col gap-3 px-4 pb-3">
            {turn.is_cut_off ? (
              <Notice tone="warning" title="This answer reached its length limit and is cut off." />
            ) : null}
            <Markdown>{turn.answer}</Markdown>
            {turn.sources.length ? (
              <ExpansionPanel
                summary={`Sources used for this answer (${turn.sources.length})`}
                className="bg-surface-container-low"
              >
                <SourcesList sources={turn.sources} />
              </ExpansionPanel>
            ) : null}
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-1 border-t border-outline-variant py-1 pr-2 pl-4">
          <span className="text-body-small text-on-surface-variant">{turn.model_label ?? "—"}</span>
          <span className="flex-1" />
          <Button
            variant="text"
            icon="pictureAsPdf"
            isLoading={isPdfLoading}
            onClick={() => {
              setIsPdfLoading(true);
              setPdfError(null);
              onDownloadPdf()
                .catch(setPdfError)
                .finally(() => setIsPdfLoading(false));
            }}
          >
            Save as PDF
          </Button>
          <Button variant="text" icon="delete" disabled={isDeleting} onClick={() => setIsConfirmOpen(true)}>
            Delete
          </Button>
        </div>
      </div>
      <ErrorNotice error={pdfError} title="Could not create the PDF" />
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Delete this question and answer?"
        confirmLabel="Delete"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          onDelete();
        }}
      >
        It is removed from this case's conversation and no longer sent to the assistant as history.
      </ConfirmDialog>
    </article>
  );
}
