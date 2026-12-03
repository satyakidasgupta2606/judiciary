import { useState } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { IconButton } from "@/shared/components/IconButton";
import { StatusChip } from "@/shared/components/StatusChip";
import { formatDateTime } from "@/shared/lib/format";
import type { DocumentEmbedding } from "../types";

type EmbeddingRowProps = { item: DocumentEmbedding; isDeleting: boolean; onDelete: () => void };

export function EmbeddingRow({ item, isDeleting, onDelete }: EmbeddingRowProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const isEmbedded = item.status === "embedded";
  return (
    <li className="flex items-center gap-3 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <p className="truncate text-body-large">{item.filename}</p>
        <p className="text-body-small text-on-surface-variant">
          {isEmbedded
            ? `${item.chunk_count} chunks · ${formatDateTime(item.embedded_at)}`
            : "Not embedded yet"}
        </p>
      </div>
      {isEmbedded ? (
        <StatusChip tone="success" icon="checkCircle" label="Embedded" />
      ) : (
        <StatusChip tone="warning" icon="pending" label="Pending" />
      )}
      <IconButton
        icon="delete"
        label={`Delete ${item.filename}`}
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
        “{item.filename}” is deleted from the case folder and from the assistant's search index. This cannot
        be undone.
      </ConfirmDialog>
    </li>
  );
}
