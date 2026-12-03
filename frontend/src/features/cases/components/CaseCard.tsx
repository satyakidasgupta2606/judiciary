import { Link } from "react-router";
import { Icon } from "@/shared/components/Icon";
import { encodeSegment } from "@/shared/lib/api";
import { formatDate } from "@/shared/lib/format";
import type { Case } from "../types";

/** The whole card is one link (one tab stop, 48 px+ target). */
export function CaseCard({ legalCase, section = "" }: { legalCase: Case; section?: string }) {
  const base = `/cases/${encodeSegment(legalCase.id)}`;
  return (
    <Link
      to={section ? `${base}/${section}` : base}
      className="state-layer flex h-full flex-col gap-2 rounded-medium border border-outline-variant bg-surface p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-title-medium text-primary">{legalCase.case_number}</span>
        <Icon name="chevronRight" className="text-on-surface-variant" />
      </span>
      {legalCase.case_name ? (
        <span className="line-clamp-2 text-body-medium">{legalCase.case_name}</span>
      ) : null}
      <span className="mt-auto flex items-center gap-1 text-body-small text-on-surface-variant">
        <Icon name="gavel" className="size-4" />
        {legalCase.court} · {legalCase.short_case_name} · updated {formatDate(legalCase.updated_at)}
      </span>
    </Link>
  );
}
