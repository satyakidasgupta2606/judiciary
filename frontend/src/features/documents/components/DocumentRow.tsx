import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { IconButton } from "@/shared/components/IconButton";
import { formatDate, formatNumber } from "@/shared/lib/format";
import type { Document } from "../types";
import { isEmbedding } from "../hooks";
import { CleaningStatusChip } from "./CleaningStatusChip";
import { EmbeddingStatusChip } from "./EmbeddingStatusChip";
import { cn } from "@/shared/lib/cn";
import { Icon } from "@/shared/components/Icon";

type DocumentRowProps = {
  document: Document;
  title: string;
  details?: ReactNode;
  isDeleting: boolean;
  isStartingEmbed: boolean;
  /** A saved summary, shown indented under the document it summarises. */
  isSummary?: boolean;
  /** This document has a saved summary: a Summary button beside its status shows or hides it. */
  hasSummary?: boolean;
  isSummaryOpen?: boolean;
  onToggleSummary?: () => void;
  onSummarize: () => void;
  /** A saved summary whose prompt was kept: show what the model was sent. */
  onShowPrompt?: () => void;
  /** Edit the document's details (who filed it; a proceeding's judges and advocates). */
  onEditDetails?: (() => void) | undefined;
  editLabel?: string;
  onEmbed: () => void;
  /** PDFs: the scanner icon, which checks the pages and cleans those that need it. */
  onClean?: () => void;
  isStartingClean?: boolean;
  onDownload: () => void;
  /** A cleaned PDF: download the cleaned copy. */
  onDownloadCleaned?: () => void;
  onDelete: () => void;
};

/** What the embed button says for each status, and why it can't be pressed (embedding, or a
 *  PDF not cleaned yet). */
function getEmbedAction(document: Document) {
  if (document.cleaning_status === "not_done" || document.cleaning_status === "cleaning") {
    return {
      label: `Embed ${document.filename}`,
      disabledReason:
        document.cleaning_status === "cleaning" ? "Cleaning now…" : "Clean it first: the scanner icon",
    };
  }
  switch (document.embedding_status) {
    case "pending":
      return { label: `Embed ${document.filename}`, disabledReason: null };
    case "outdated":
      return { label: `Embed ${document.filename} with the current model`, disabledReason: null };
    case "failed":
      return { label: `Embed ${document.filename} again`, disabledReason: null };
    case "embedded":
      return { label: `Re-embed ${document.filename}`, disabledReason: null };
    case "queued":
    case "embedding":
      return { label: `Embed ${document.filename}`, disabledReason: "Embedding now…" };
  }
}

/** [2, 3, 4, 9] -> "2–4, 9". */
function describePages(pages: number[]) {
  const runs: [number, number][] = [];
  for (const page of [...pages].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  return runs.map(([first, end]) => (first === end ? `${first}` : `${first}–${end}`)).join(", ");
}

export function DocumentRow({
  document,
  title,
  details,
  isDeleting,
  isStartingEmbed,
  isSummary = false,
  hasSummary = false,
  isSummaryOpen = false,
  onToggleSummary,
  onSummarize,
  onShowPrompt,
  onEditDetails,
  editLabel = "Edit",
  onEmbed,
  onClean,
  isStartingClean = false,
  onDownload,
  onDownloadCleaned,
  onDelete,
}: DocumentRowProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isReembedConfirmOpen, setIsReembedConfirmOpen] = useState(false);
  const embed = getEmbedAction(document);
  return (
    <li
      className={cn(
        "flex items-center gap-2 py-2 pr-2",
        isSummary ? "bg-surface-container-low pl-10" : "pl-4",
      )}
    >
      {isSummary ? (
        <Icon name="subdirectoryArrowRight" className="size-5 shrink-0 text-on-surface-variant" />
      ) : null}
      <div className="min-w-0 flex-1 py-1">
        <p className="truncate text-body-large">
          {isSummary ? <span className="mr-2 text-label-large text-primary">Summary</span> : null}
          {title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-body-small text-on-surface-variant">
          {details}
          {document.filed_by.length ? (
            <span>
              Filed by {document.filed_by_side === "respondent" ? "respondent" : "petitioner"}
              {document.filed_by.length > 1 ? "s" : ""}: {document.filed_by.join(", ")}
            </span>
          ) : null}
          <span>Uploaded {formatDate(document.uploaded_at)}</span>
          {document.char_count != null ? <span>{formatNumber(document.char_count)} characters</span> : null}
          {document.cleaning_status === "cleaned" && document.cleaned_pages.length ? (
            <span>
              {document.cleaned_pages.length === 1 ? "Page" : "Pages"} {describePages(document.cleaned_pages)}{" "}
              of {formatNumber(document.page_count ?? 0)} cleaned by {document.read_model_label}
            </span>
          ) : null}
          {document.pages_failed.length ? (
            <span className="text-error">
              {document.pages_failed.length === 1 ? "Page" : "Pages"} {describePages(document.pages_failed)}{" "}
              couldn't be read ({document.pages_failed_reason ?? "no reason given"}): kept as{" "}
              {document.pages_failed.length === 1 ? "it is" : "they are"}; clean again to retry
            </span>
          ) : null}
          {isSummary && document.summary_model_label ? (
            <span>
              By {document.summary_model_label}
              {document.summary_thinking_label ? ` · thinking ${document.summary_thinking_label}` : ""}
            </span>
          ) : null}
          {/\.pdf$/i.test(document.filename) && !isSummary ? (
            <CleaningStatusChip document={document} />
          ) : null}
          <EmbeddingStatusChip document={document} />
          {hasSummary ? (
            <button
              type="button"
              aria-expanded={isSummaryOpen}
              aria-label={`${isSummaryOpen ? "Hide" : "Show"} the summary of ${document.filename}`}
              onClick={onToggleSummary}
              className={cn(
                "relative inline-flex h-8 items-center gap-1 rounded-small border border-outline px-3 text-label-large",
                "after:absolute after:-inset-2 after:content-['']", // 48 px touch target
                "transition-colors hover:bg-primary/8 focus-visible:outline-2 focus-visible:outline-primary",
                isSummaryOpen ? "bg-secondary-container text-on-secondary-container" : "text-primary",
              )}
            >
              <Icon name="summarize" className="size-4" />
              Summary
              <Icon name={isSummaryOpen ? "keyboardArrowUp" : "keyboardArrowDown"} className="size-4" />
            </button>
          ) : null}
        </div>
        {document.cleaning_error ? (
          <p className="mt-1 text-body-small text-error">{document.cleaning_error}</p>
        ) : null}
        {document.embedding_error ? (
          <p className="mt-1 text-body-small text-error">
            {document.embedding_error} Embed again to carry on from where it stopped: what was done is kept.
          </p>
        ) : null}
      </div>
      {onEditDetails && !isSummary ? (
        <IconButton icon="edit" label={`${editLabel} ${document.filename}`} onClick={onEditDetails} />
      ) : null}
      {isSummary ? null : (
        <IconButton
          icon="summarize"
          label={`Summarize ${document.filename}`}
          // Summarizes the cleaned copy, or the original if no page needed cleaning.
          disabledReason={
            document.cleaning_status === "not_done"
              ? "Clean it first: the scanner icon"
              : document.cleaning_status === "cleaning"
                ? "Cleaning now…"
                : null
          }
          onClick={onSummarize}
        />
      )}
      {isSummary && document.has_prompt && onShowPrompt ? (
        <IconButton icon="article" label={`Prompt for ${document.filename}`} onClick={onShowPrompt} />
      ) : null}
      <IconButton
        icon="databaseUpload"
        label={embed.label}
        disabledReason={isStartingEmbed ? "Starting…" : embed.disabledReason}
        onClick={() => (document.embedding_status === "embedded" ? setIsReembedConfirmOpen(true) : onEmbed())}
      />
      {onClean && /\.pdf$/i.test(document.filename) ? (
        <IconButton
          icon="documentScanner"
          label={
            document.cleaning_status === "not_done"
              ? `Clean ${document.filename}`
              : `Check and clean ${document.filename} again`
          }
          disabledReason={
            isStartingClean
              ? "Starting…"
              : document.cleaning_status === "cleaning"
                ? "Cleaning now…"
                : isEmbedding(document)
                  ? "Embedding now…"
                  : null
          }
          onClick={onClean}
        />
      ) : null}
      <IconButton icon="download" label={`Download ${document.filename}`} onClick={onDownload} />
      {onDownloadCleaned && document.cleaning_status === "cleaned" ? (
        <IconButton
          icon="pictureAsPdf"
          label={`Download the cleaned copy of ${document.filename}`}
          onClick={onDownloadCleaned}
        />
      ) : null}
      <IconButton
        icon="delete"
        label={`Delete ${document.filename}`}
        disabled={isDeleting}
        onClick={() => setIsConfirmOpen(true)}
      />
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Delete this document?"
        confirmLabel="Delete"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          onDelete();
        }}
      >
        “{document.filename}” is deleted from the case folder and from the assistant's search index. This
        cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={isReembedConfirmOpen}
        title="Embed this document again?"
        confirmLabel="Re-embed"
        onCancel={() => setIsReembedConfirmOpen(false)}
        onConfirm={() => {
          setIsReembedConfirmOpen(false);
          onEmbed();
        }}
      >
        “{document.filename}” is already embedded. Its passages in the search index are replaced, and the
        embedding is charged again.
      </ConfirmDialog>
    </li>
  );
}
