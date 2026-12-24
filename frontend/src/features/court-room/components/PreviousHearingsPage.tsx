import { useState } from "react";
import { useMe } from "@/features/users/hooks";
import { formatLongDate, formatTime, getEndTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useCourtRoomPrevious, useEndPreviousHearing } from "../hooks";
import type { CourtRoomPrevious } from "../types";

type Hearing = CourtRoomPrevious["hearings"][number];

/** Court Room -> Previous Hearing: earlier hearings where you are the Lead Judge that you
 *  never ended. Ending one files its arguments, questions and order in Court Proceedings. */
export function PreviousHearingsPage() {
  const previous = useCourtRoomPrevious();
  const end = useEndPreviousHearing();
  const me = useMe();
  const showSnackbar = useSnackbar();
  const [toEnd, setToEnd] = useState<Hearing | null>(null);
  const hearings = previous.data?.hearings ?? [];

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Previous Hearing"
        supportingText={`Earlier hearings where you are the Lead Judge${
          previous.data?.judge_names.length ? ` (${previous.data.judge_names.join(", ")})` : ""
        } that haven't been ended.`}
      />
      <ErrorNotice error={previous.error ?? end.error} title="That didn't work" />
      {previous.isPending ? <LoadingState label="Loading earlier hearings…" /> : null}
      {previous.data && !previous.data.judge_names.length ? (
        <Notice tone="info" title="You're not set up as a judge">
          An admin adds your sign-in email{me.data?.email ? ` (${me.data.email})` : ""} to your entry in
          Master → Judges.
        </Notice>
      ) : null}
      {previous.data?.judge_names.length && !hearings.length ? (
        <EmptyState>Every earlier hearing where you are the Lead Judge has been ended.</EmptyState>
      ) : null}
      {hearings.length ? (
        <ul aria-label="Previous hearings" className="flex flex-col gap-2">
          {hearings.map((hearing) => (
            <li
              key={hearing.id}
              className="flex flex-col gap-2 rounded-medium border border-outline-variant bg-surface-container-low p-4 medium:flex-row medium:items-center medium:gap-6"
            >
              <span className="flex w-60 shrink-0 flex-col">
                <span className="text-title-medium">{formatLongDate(hearing.hearing_date)}</span>
                <span className="text-body-medium text-on-surface-variant">
                  {formatTime(hearing.start_time)} –{" "}
                  {formatTime(getEndTime(hearing.start_time, hearing.duration_minutes))}
                </span>
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-title-medium">{hearing.case_no}</span>
                <span className="truncate text-body-medium text-on-surface-variant">
                  {[`Court No ${hearing.court_no}`, hearing.causelist_type].join(" · ")}
                </span>
              </span>
              <Button
                variant="tonal"
                icon="gavel"
                isLoading={end.isPending && end.variables === hearing.id}
                onClick={() => setToEnd(hearing)}
              >
                End hearing
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <ConfirmDialog
        isOpen={toEnd !== null}
        title="End this hearing?"
        confirmLabel="End hearing"
        onCancel={() => setToEnd(null)}
        onConfirm={() => {
          const hearing = toEnd;
          setToEnd(null);
          if (!hearing) return;
          end.mutate(hearing.id, {
            onSuccess: (result) =>
              showSnackbar(
                result.record_filename
                  ? `Ended: filed in Court Proceedings as “${result.record_filename}”`
                  : "Ended: nothing was recorded",
              ),
          });
        }}
      >
        {toEnd
          ? `${toEnd.case_no}, ${formatLongDate(toEnd.hearing_date)}: its arguments, the bench's questions and replies and the order are merged, in time order, into the case's Court Proceedings. The hearing closes and can't be reopened.`
          : null}
      </ConfirmDialog>
    </div>
  );
}
