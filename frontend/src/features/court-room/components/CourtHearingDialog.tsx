import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { joinKeys } from "@/features/join/api";
import { formatShortDate, formatTime, getEndTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { TextField } from "@/shared/components/TextField";
import { cn } from "@/shared/lib/cn";
import { courtRoomApi } from "../api";
import { courtRoomKeys, useCourtRoomHearing } from "../hooks";
import { buildJoinLink } from "../joinLink";
import type { Attendee, CourtRoomHearing } from "../types";
import { ArgumentsBox } from "./ArgumentsBox";
import { CaseDetailsDialog } from "./CaseDetailsDialog";
import { CaseDocuments } from "./CaseDocuments";
import { HearingConversation } from "./HearingConversation";
import { HearingRetrievalSettings } from "./HearingRetrievalSettings";

/** Someone expected at the hearing: `name` as they join, `label` as shown (e.g. "Surya Kant (Lead)"). */
type Person = { name: string; label: string; isYou?: boolean };

const toPeople = (names: string[]): Person[] => names.map((name) => ({ name, label: name }));

/** The bench or one side's advocates as a row of chips: green with the time once joined. */
function AttendanceList({
  title,
  people,
  attendance,
}: {
  title: string;
  people: Person[];
  attendance: Attendee[];
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">{title}</h3>
      {people.length ? (
        <ul className="flex flex-wrap gap-2">
          {people.map(({ name, label, isYou = false }) => {
            const joined = attendance.find((attendee) => attendee.name === name);
            return (
              <li
                key={name}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-small px-3 text-label-large",
                  joined
                    ? "bg-success-container text-on-success-container"
                    : "border border-outline-variant text-on-surface",
                  isYou && "ring-2 ring-primary",
                )}
              >
                {joined ? <Icon name="howToReg" className="size-4" /> : null}
                <span>
                  {label}
                  {joined
                    ? ` · Joined ${formatTime(new Date(joined.joined_at).toTimeString().slice(0, 5))}`
                    : ""}
                </span>
                {joined ? null : <span className="sr-only">(not joined)</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-body-medium text-on-surface-variant">None on the case.</p>
      )}
    </section>
  );
}

/** "Supreme Court · Court No 1 · 5 Dec 2026, 10:30 am – 11:00 am · Regular" */
function describeHearing(hearing: CourtRoomHearing["hearing"]): string {
  const end = getEndTime(hearing.start_time, hearing.duration_minutes);
  return [
    hearing.court,
    `Court No ${hearing.court_no}`,
    `${formatShortDate(hearing.hearing_date)}, ${formatTime(hearing.start_time)} – ${formatTime(end)}`,
    hearing.causelist_type,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "1 of 2 joined" for one group. */
function countJoined(people: Person[], attendance: Attendee[]): string {
  const joined = people.filter((person) =>
    attendance.some((attendee) => attendee.name === person.name),
  ).length;
  return `${joined} of ${people.length} joined`;
}

type CourtHearingDialogProps = { hearingId: string | null; onClose: () => void };

/**
 * A hearing in court: the join link (copy it to the judges and advocates) at the top, then the
 * bench and both sides' advocates, each marked as they join (checked every 10 seconds).
 */
export function CourtHearingDialog({ hearingId, onClose }: CourtHearingDialogProps) {
  const detail = useCourtRoomHearing(hearingId);
  const [isCopied, setIsCopied] = useState(false);
  const [isCaseDetailsOpen, setIsCaseDetailsOpen] = useState(false);
  const [isEndOpen, setIsEndOpen] = useState(false);
  const queryClient = useQueryClient();
  const end = useMutation({
    mutationFn: (id: string) => courtRoomApi.end(id),
    onSuccess: (result) => {
      if (data) queryClient.setQueryData(joinKeys.arguments(data.join_token), result);
      void queryClient.invalidateQueries({ queryKey: courtRoomKeys.hearing(hearingId ?? "") });
      void queryClient.invalidateQueries({ queryKey: ["join"] }); // the record is now in Documents
    },
  });
  const [copyError, setCopyError] = useState<unknown>(null);
  const data = detail.data;
  const link = data ? buildJoinLink(data.join_token) : "";
  const attendance = data?.attendance ?? [];
  const bench: Person[] =
    data?.hearing.judges.map((judge) => {
      const isYou = data.my_judge_ids.includes(judge.id);
      const notes = [judge.is_lead ? "Lead" : "", isYou ? "You" : ""].filter(Boolean);
      return {
        name: judge.name,
        label: notes.length ? `${judge.name} (${notes.join(", ")})` : judge.name,
        isYou,
      };
    }) ?? [];
  const advocates = [
    ...toPeople(data?.petitioner_advocates ?? []),
    ...toPeople(data?.respondent_advocates ?? []),
  ];
  const onSide = (side: Attendee["side"]) => attendance.filter((attendee) => attendee.side === side);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setIsCopied(true);
      setCopyError(null);
    } catch (error) {
      setCopyError(error);
    }
  }

  return (
    <>
      <Dialog
        isOpen={hearingId !== null}
        onClose={() => {
          setIsCopied(false);
          onClose();
        }}
        title={data?.hearing.case_no ?? "Hearing"}
        subtitle={
          data ? (
            <>
              {data.case_name ? <p>{data.case_name}</p> : null}
              <p className="font-bold text-on-surface">{describeHearing(data.hearing)}</p>
            </>
          ) : null
        }
        headerAction={
          data ? (
            <Button variant="outlined" icon="article" onClick={() => setIsCaseDetailsOpen(true)}>
              Case Details
            </Button>
          ) : null
        }
        variant="wide"
        actions={
          <>
            {data && !data.ended_at ? (
              <Button variant="text" icon="gavel" onClick={() => setIsEndOpen(true)}>
                End hearing
              </Button>
            ) : null}
            <Button variant="text" onClick={onClose}>
              Close
            </Button>
          </>
        }
      >
        {detail.isPending ? <LoadingState label="Opening the hearing…" /> : null}
        <ErrorNotice error={end.error} title="Couldn't end the hearing" />
        <ErrorNotice error={detail.error} title="Couldn't open the hearing" />
        {data ? (
          <div className="flex flex-col gap-5">
            {data.ended_at ? null : (
              <div className="flex flex-col gap-1">
                <div className="flex items-start gap-2">
                  <TextField
                    label="Link to join"
                    className="flex-1"
                    value={link}
                    readOnly
                    onFocus={(event) => event.target.select()}
                    supportingText="Send this to the judges and advocates. It works today only; they sign in with the email the court has for them."
                  />
                  <Button
                    variant="tonal"
                    icon={isCopied ? "check" : "contentCopy"}
                    className="mt-2"
                    onClick={() => void copyLink()}
                  >
                    {isCopied ? "Copied" : "Copy"}
                  </Button>
                </div>
                <ErrorNotice error={copyError} title="Couldn't copy: select the link and copy it instead" />
              </div>
            )}
            <p className="text-label-large text-on-surface-variant" aria-live="polite">
              Bench: {countJoined(bench, onSide("bench"))} · Advocates:{" "}
              {countJoined(
                advocates,
                attendance.filter((attendee) => attendee.side !== "bench"),
              )}
            </p>
            <AttendanceList title="Bench" people={bench} attendance={onSide("bench")} />
            <AttendanceList
              title="Petitioner's Advocates"
              people={toPeople(data.petitioner_advocates)}
              attendance={onSide("petitioner")}
            />
            <AttendanceList
              title="Respondent's Advocates"
              people={toPeople(data.respondent_advocates)}
              attendance={onSide("respondent")}
            />
            {data.hearing.case_id && !data.ended_at ? (
              <HearingRetrievalSettings hearingId={data.hearing.id} saved={data.retrieval} />
            ) : null}
            {data.hearing.case_id ? (
              <ArgumentsBox
                token={data.join_token}
                liveModelLabel={data.live_dictation_model_label ?? null}
              />
            ) : null}
            <HearingConversation token={data.join_token} isEnded={Boolean(data.ended_at)} />
            {data.hearing.case_id ? <CaseDocuments token={data.join_token} /> : null}
          </div>
        ) : null}
      </Dialog>
      <ConfirmDialog
        isOpen={isEndOpen}
        title="End this hearing?"
        confirmLabel="End hearing"
        onCancel={() => setIsEndOpen(false)}
        onConfirm={() => {
          setIsEndOpen(false);
          if (data) end.mutate(data.hearing.id);
        }}
      >
        All arguments are merged, in time order, into one record in the case's Court Proceedings, and no more
        arguments can be made. This can't be undone.
      </ConfirmDialog>
      {/* Beside the hearing dialog (not inside it), and only while open. */}
      {data && isCaseDetailsOpen ? (
        <CaseDetailsDialog detail={data} isOpen onClose={() => setIsCaseDetailsOpen(false)} />
      ) : null}
    </>
  );
}
