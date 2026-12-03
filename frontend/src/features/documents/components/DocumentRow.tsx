import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { IconButton } from "@/shared/components/IconButton";
import { formatDate } from "@/shared/lib/format";
import type { Document } from "../types";
import { EmbeddingStatusChip } from "./EmbeddingStatusChip";

type DocumentRowProps = {
  document: Document;
  title: string;
  details?: ReactNode;
  isDeleting: boolean;
  isStartingEmbed: boolean;
  onEmbed: () => void;
  onDownload: () => void;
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
  onEmbed,
  onDownload,
  onDelete,
}: DocumentRowProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isReembedConfirmOpen, setIsReembedConfirmOpen] = useState(false);
  const embed = getEmbedAction(document);
  return (
    <li className="flex items-center gap-2 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <p className="truncate text-body-large">{title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-body-small text-on-surface-variant">
          {details}
          <span>Uploaded {formatDate(document.uploaded_at)}</span>
          <EmbeddingStatusChip document={document} />
        </div>
        {document.embedding_error ? (
          <p className="mt-1 text-body-small text-error">{document.embedding_error}</p>
        ) : null}
      </div>
      <IconButton
        icon="databaseUpload"
        label={embed.label}
        disabledReason={isStartingEmbed ? "Starting…" : embed.disabledReason}
        onClick={() => (document.embedding_status === "embedded" ? setIsReembedConfirmOpen(true) : onEmbed())}
      />
      <IconButton icon="download" label={`Download ${document.filename}`} onClick={onDownload} />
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
