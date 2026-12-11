import { Link } from "react-router";
import { IconButton } from "@/shared/components/IconButton";
import { StatusChip } from "@/shared/components/StatusChip";
import { formatDuration, formatShortDate, formatTime, getEndTime } from "../dates";
import type { Hearing } from "../types";

type HearingItemProps = {
  hearing: Hearing;
  /** Show the hearing's date (a list across dates, e.g. a case's hearings). */
  isShowingDate?: boolean;
  onEdit: (hearing: Hearing) => void;
  onReschedule: (hearing: Hearing) => void;
  onDelete: (hearing: Hearing) => void;
};

/**
 * One scheduled hearing: time, court, case, cause list, advocates, bench, and the date it was
 * rescheduled from (rescheduled hearings themselves are not listed).
 */
export function HearingItem({
  hearing,
  isShowingDate = false,
  onEdit,
  onReschedule,
  onDelete,
}: HearingItemProps) {
  const end = getEndTime(hearing.start_time, hearing.duration_minutes);
  return (
    <li className="flex flex-col gap-2 rounded-medium border border-outline-variant bg-surface-container-low p-3 medium:flex-row medium:items-start">
      <div className="flex shrink-0 flex-col medium:w-48">
        {isShowingDate ? (
          <Link to={`/roster/${hearing.hearing_date}`} className="text-title-small text-primary underline">
            {formatShortDate(hearing.hearing_date)}
          </Link>
        ) : null}
        <span className="text-title-medium">
          {formatTime(hearing.start_time)} – {formatTime(end)}
        </span>
        <span className="text-body-small text-on-surface-variant">
          {formatDuration(hearing.duration_minutes)}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-title-medium">{hearing.case_no}</span>
          <span className="text-body-medium text-on-surface-variant">
            {[hearing.court, `Court No ${hearing.court_no}`].filter(Boolean).join(" · ")}
          </span>
          <StatusChip icon="gavel" label={hearing.causelist_type} />
        </div>
        {hearing.petitioner_advocates.length || hearing.respondent_advocates.length ? (
          <p className="text-body-medium">
            <span className="text-on-surface-variant">Petitioner: </span>
            {hearing.petitioner_advocates.join(", ") || "—"}
            <span className="text-on-surface-variant"> · Respondent: </span>
            {hearing.respondent_advocates.join(", ") || "—"}
          </p>
        ) : null}
        <p className="text-body-medium">
          <span className="text-on-surface-variant">Bench: </span>
          {hearing.judges.map((judge) => (judge.is_lead ? `${judge.name} (Lead)` : judge.name)).join(", ")}
        </p>
        {hearing.rescheduled_from_date ? (
          <p className="text-body-small text-on-surface-variant">
            Rescheduled from {formatShortDate(hearing.rescheduled_from_date)}
            {hearing.rescheduled_from_time ? `, ${formatTime(hearing.rescheduled_from_time)}` : ""}
            {hearing.reschedule_reason ? ` · ${hearing.reschedule_reason}` : ""}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-1 self-end medium:self-start">
        <IconButton icon="edit" label={`Edit ${hearing.case_no}`} onClick={() => onEdit(hearing)} />
        <IconButton
          icon="eventRepeat"
          label={`Reschedule ${hearing.case_no}`}
          onClick={() => onReschedule(hearing)}
        />
        <IconButton icon="delete" label={`Delete ${hearing.case_no}`} onClick={() => onDelete(hearing)} />
      </div>
    </li>
  );
}
