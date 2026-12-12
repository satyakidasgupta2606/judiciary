import { StatusChip } from "@/shared/components/StatusChip";
import { formatNumber } from "@/shared/lib/format";
import type { Document } from "../types";

/** A PDF's cleaning: not done (not embedded until it is), cleaning, cleaned, or not required. */
export function CleaningStatusChip({ document }: { document: Document }) {
  switch (document.cleaning_status) {
    case "not_done":
      return <StatusChip tone="warning" icon="documentScanner" label="Cleaning not done" />;
    case "cleaning":
      return (
        <StatusChip
          tone="warning"
          icon="hourglassTop"
          label={
            document.read_page_total
              ? `Cleaning… ${formatNumber(document.read_page_done ?? 0)}/${formatNumber(document.read_page_total)} pages`
              : "Checking pages…"
          }
        />
      );
    case "cleaned":
      return (
        <StatusChip
          tone="success"
          icon="checkCircle"
          label={`Cleaned · ${document.cleaned_pages.length} page${document.cleaned_pages.length === 1 ? "" : "s"}`}
        />
      );
    case "not_required":
      return <StatusChip tone="success" icon="checkCircle" label="Cleaning not required" />;
  }
}
