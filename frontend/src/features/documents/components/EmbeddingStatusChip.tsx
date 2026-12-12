import { StatusChip } from "@/shared/components/StatusChip";
import { formatNumber } from "@/shared/lib/format";
import type { Document } from "../types";

export function EmbeddingStatusChip({ document }: { document: Document }) {
  switch (document.embedding_status) {
    case "embedded":
      return document.chunk_count ? (
        <StatusChip
          tone="success"
          icon="checkCircle"
          // "Embedded · 5 chunks of 1,677": the Chunk Size it was embedded with (unknown for old ones).
          label={`Embedded · ${document.chunk_count} chunk${document.chunk_count === 1 ? "" : "s"}${
            document.chunk_size_chars ? ` of ${formatNumber(document.chunk_size_chars)}` : ""
          }`}
        />
      ) : (
        <StatusChip tone="warning" icon="warning" label="No text found" />
      );
    case "pending":
      return <StatusChip tone="warning" icon="pending" label="Not embedded yet" />;
    case "outdated":
      // Embedded with an older Embed model: not searched until embedded again.
      return <StatusChip tone="warning" icon="warning" label="Older model · embed again" />;
    case "queued":
      return <StatusChip tone="warning" icon="hourglassTop" label="Embedding…" />;
    case "embedding":
      // "Embedding… 120/512": chunks embedded so far, saved after each batch (refreshed every 2 s).
      return (
        <StatusChip
          tone="warning"
          icon="hourglassTop"
          label={
            document.total_chunk_count
              ? `Embedding… ${formatNumber(document.embedded_chunk_count ?? 0)}/${formatNumber(document.total_chunk_count)}`
              : "Embedding…"
          }
        />
      );
    case "failed":
      return <StatusChip tone="error" icon="error" label="Embedding failed" />;
  }
}
