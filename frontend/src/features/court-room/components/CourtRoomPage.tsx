import { useState } from "react";
import { useMe } from "@/features/users/hooks";
import { formatLongDate, formatTime, getEndTime } from "@/features/roster/dates";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useCourtRoomToday } from "../hooks";
import { CourtHearingDialog } from "./CourtHearingDialog";

/** Court Room: today's hearings where the signed-in judge is the Lead Judge. */
export function CourtRoomPage() {
  const today = useCourtRoomToday();
  const me = useMe();
  const [openId, setOpenId] = useState<string | null>(null);
  const hearings = today.data?.hearings ?? [];

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Court Room"
        supportingText={
          today.data
            ? `${formatLongDate(today.data.date)}: your hearings as Lead Judge${
                today.data.judge_names.length ? ` (${today.data.judge_names.join(", ")})` : ""
              }.`
            : "Today's hearings where you are the Lead Judge."
        }
      />
      <ErrorNotice error={today.error} title="Couldn't load today's hearings" />
      {today.isPending ? <LoadingState label="Loading today's hearings…" /> : null}
      {today.data && !today.data.judge_names.length ? (
        <Notice tone="info" title="You're not set up as a judge">
          An admin adds your sign-in email{me.data?.email ? ` (${me.data.email})` : ""} to your entry in
          Master → Judges; then the hearings where you are Lead Judge appear here.
        </Notice>
      ) : null}
      {today.data?.judge_names.length && !hearings.length ? (
        <EmptyState>No hearings today where you are the Lead Judge.</EmptyState>
      ) : null}
      {hearings.length ? (
        <ul aria-label="Today's hearings" className="flex flex-col gap-2">
          {hearings.map((hearing) => (
            <li key={hearing.id}>
              <button
                type="button"
                className="state-layer flex w-full flex-col gap-1 rounded-medium border border-outline-variant bg-surface-container-low p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary medium:flex-row medium:items-center medium:gap-6"
                onClick={() => setOpenId(hearing.id)}
              >
                <span className="w-44 shrink-0 text-title-medium">
                  {formatTime(hearing.start_time)} –{" "}
                  {formatTime(getEndTime(hearing.start_time, hearing.duration_minutes))}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-title-medium">{hearing.case_no}</span>
                  <span className="truncate text-body-medium text-on-surface-variant">
                    {[`Court No ${hearing.court_no}`, hearing.causelist_type].join(" · ")}
                  </span>
                </span>
                <Icon name="chevronRight" className="hidden size-6 text-on-surface-variant medium:block" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <CourtHearingDialog hearingId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
