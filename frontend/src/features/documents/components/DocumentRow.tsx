import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { IconButton } from "@/shared/components/IconButton";
import { formatDate, formatNumber } from "@/shared/lib/format";
import type { Document } from "../types";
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
  onDownload: () => void;
  /** PDFs: download the cleaned copy (the text that is embedded and summarized). */
  onDownloadCleaned?: () => void;
  onDelete: () => void;
};

/** What the embed button says for each status, and why it can't be pressed while embedding. */
function getEmbedAction(document: Document) {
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
          {document.pages_read_count ? (
            <span>
              {formatNumber(document.pages_read_count)} of {formatNumber(document.page_count ?? 0)} pages read
              from images by {document.read_model_label}
            </span>
          ) : null}
          {document.pages_failed.length ? (
            <span className="text-error">
              {document.pages_failed.length === 1 ? "Page" : "Pages"} {document.pages_failed.join(", ")}{" "}
              couldn't be read ({document.pages_failed_reason ?? "no reason given"}): kept with their own
              text; embed again to retry {document.pages_failed.length === 1 ? "it" : "them"}
            </span>
          ) : null}
          {document.pages_unread_count ? (
            <span className="text-error">
              {formatNumber(document.pages_unread_count)} pages are images and weren't read: enable a Read
              Pages model in Master → Models, then embed again
            </span>
          ) : null}
          {isSummary && document.summary_model_label ? (
            <span>
              By {document.summary_model_label}
              {document.summary_thinking_label ? ` · thinking ${document.summary_thinking_label}` : ""}
            </span>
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
        <IconButton icon="summarize" label={`Summarize ${document.filename}`} onClick={onSummarize} />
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
      <IconButton icon="download" label={`Download ${document.filename}`} onClick={onDownload} />
      {onDownloadCleaned && /\.pdf$/i.test(document.filename) ? (
        <IconButton
          icon="documentScanner"
          label={`Download the cleaned PDF of ${document.filename}`}
          disabledReason={
            ["queued", "embedding"].includes(document.embedding_status)
              ? "Ready once its pages are read and it is embedded"
              : null
          }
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
