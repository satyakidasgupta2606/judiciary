import { useMutation, useQueryClient } from "@tanstack/react-query";
import { signOut } from "firebase/auth";
import { useState } from "react";
import { useAuth } from "@/features/auth/hooks";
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
import { auth } from "@/shared/lib/firebase";
import { courtRoomApi } from "../api";
import { courtRoomKeys, useCourtRoomHearing } from "../hooks";
import { buildJoinLink } from "../joinLink";
import { formatCountdown, useCountdown } from "../countdown";
import type { Attendee, CourtRoomHearing, Floor, FloorCreate } from "../types";
import { ArgumentsBox } from "./ArgumentsBox";
import { CallOnDialog } from "./CallOnDialog";
import { CaseDetailsDialog } from "./CaseDetailsDialog";
import { CaseDocuments } from "./CaseDocuments";
import { BenchQuestions } from "./BenchQuestions";
import { LiveSpeaking } from "./LiveSpeaking";
import { useHearingEvents } from "../useHearingEvents";
import { CrossExamStartDialog } from "./CrossExamStartDialog";
import { CrossExamWindow } from "./CrossExamWindow";
import { HearingRetrievalSettings } from "./HearingRetrievalSettings";
import { HearingPromptNote } from "./HearingPromptNote";
import { LiveRoom, LiveRoomProvider } from "./LiveRoom";
import { PersonPhoto } from "./PersonPhoto";

/** Someone expected at the hearing: `name` as they join, `label` as shown (e.g. "Surya Kant (Lead)"). */
type Person = { name: string; label: string; isYou?: boolean };

const toPeople = (names: string[]): Person[] => names.map((name) => ({ name, label: name }));

/** The time left on the chip of the advocate called on with a time limit. */
function ChipTimer({ endsAt }: { endsAt: string }) {
  const secondsLeft = useCountdown(endsAt);
  if (secondsLeft === null) return null;
  return (
    <span
      className={cn(
        "rounded-extra-small px-1.5 tabular-nums",
        secondsLeft > 0 ? "bg-primary text-on-primary" : "bg-error text-on-error",
      )}
    >
      {secondsLeft > 0 ? formatCountdown(secondsLeft) : "Time's up"}
    </span>
  );
}

/** The bench or one side's advocates as a row of chips: green with the time once joined. With
 *  `onPick` (advocates, for the Lead Judge) each is a button: clicking opens Call on (with a
 *  time limit), or, for the one called on, their time and End the call. */
function AttendanceList({
  title,
  people,
  attendance,
  floor = null,
  onPick,
}: {
  title: string;
  people: Person[];
  attendance: Attendee[];
  floor?: Floor | null;
  onPick?: ((name: string) => void) | undefined;
}) {
  const calledOn = floor?.name ?? null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">{title}</h3>
      {people.length ? (
        <ul className="flex flex-wrap gap-2">
          {people.map(({ name, label, isYou = false }) => {
            const joined = attendance.find((attendee) => attendee.name === name);
            const isCalled = calledOn === name;
            const chip = cn(
              "inline-flex h-9 items-center gap-2 rounded-small px-3 text-label-large",
              joined
                ? "bg-success-container text-on-success-container"
                : "border border-outline-variant text-on-surface",
              isYou && "ring-2 ring-primary",
              isCalled && "ring-3 ring-primary ring-offset-2 ring-offset-surface",
            );
            const content = (
              <>
                {isCalled ? (
                  <Icon name="recordVoiceOver" className="size-4" />
                ) : joined ? (
                  <Icon name="howToReg" className="size-4" />
                ) : null}
                <span>
                  {label}
                  {joined
                    ? ` · Joined ${formatTime(new Date(joined.joined_at).toTimeString().slice(0, 5))}`
                    : ""}
                </span>
                {isCalled && floor?.ends_at ? <ChipTimer endsAt={floor.ends_at} /> : null}
                {joined ? null : <span className="sr-only">(not joined)</span>}
              </>
            );
            // Only an advocate who has joined can be called on; the one called on stays clickable
            // so the Lead Judge can give more time or end the call.
            const canPick = Boolean(joined) || isCalled;
            return (
              <li key={name}>
                {onPick ? (
                  <button
                    type="button"
                    className={cn(
                      chip,
                      canPick ? "cursor-pointer hover:brightness-95" : "cursor-not-allowed",
                    )}
                    aria-pressed={isCalled}
                    aria-haspopup={canPick ? "dialog" : undefined}
                    aria-disabled={!canPick}
                    title={
                      isCalled
                        ? `${name}'s time: give more time or end the call`
                        : canPick
                          ? `Call on ${name}, with a time limit`
                          : `${name} hasn't joined yet: you can call on them once they join`
                    }
                    onClick={() => {
                      if (canPick) onPick(name);
                    }}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={chip}>{content}</span>
                )}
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
 * bench and both sides' advocates, each marked as they join (pushed the moment they do).
 */
export function CourtHearingDialog({ hearingId, onClose }: CourtHearingDialogProps) {
  const detail = useCourtRoomHearing(hearingId);
  const [isCopied, setIsCopied] = useState(false);
  const [isCaseDetailsOpen, setIsCaseDetailsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [isOrderOpen, setIsOrderOpen] = useState(false);
  const [isCrossStartOpen, setIsCrossStartOpen] = useState(false);
  // The cross-examination pop-up opens by itself when one starts; closed, it stays closed.
  const [dismissedExamId, setDismissedExamId] = useState<string | null>(null);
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
  const [pickedName, setPickedName] = useState<string | null>(null);
  const callOn = useMutation({
    mutationFn: (body: FloorCreate) => courtRoomApi.callOn(hearingId ?? "", body),
    onSuccess: (floor, body) => {
      queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearingId ?? ""), (hearing) =>
        hearing ? { ...hearing, floor } : hearing,
      );
      if (!body.add_minutes) setPickedName(null); // called on, or the call ended: done
    },
  });
  const [copyError, setCopyError] = useState<unknown>(null);
  const data = detail.data;
  const { user } = useAuth();
  const leadName = data?.hearing.judges.find((judge) => judge.is_lead)?.name ?? "";
  // Everything in the hearing is pushed here as it happens (no checking every few seconds).
  useHearingEvents(data?.join_token ?? null, { hearingId, isEnded: Boolean(data?.ended_at) });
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
        topBar={
          // Like the hearing page of advocates and the other judges: Hearing, you, Sign out.
          <div className="flex items-center gap-3">
            <Icon name="balance" className="size-7 text-primary" />
            <p className="flex flex-1 flex-wrap items-baseline gap-x-3 text-headline-small text-on-surface">
              Hearing
              {leadName ? <span className="text-title-large text-primary">{leadName}</span> : null}
              {data && leadName ? (
                <PersonPhoto token={data.join_token} name={leadName} judgeId={data.judge_photos[leadName]} />
              ) : null}
            </p>
            {user ? (
              <span className="flex items-center gap-2 text-body-small text-on-surface-variant">
                {user.email}
                <Button variant="text" onClick={() => void signOut(auth)}>
                  Sign out
                </Button>
              </span>
            ) : null}
          </div>
        }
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
            <span className="flex grow-[999] flex-wrap items-center gap-2">
              <Button variant="outlined" icon="article" onClick={() => setIsCaseDetailsOpen(true)}>
                Case Details
              </Button>
              {data.hearing.case_id && !data.ended_at ? (
                <Button variant="outlined" icon="tune" onClick={() => setIsSettingsOpen(true)}>
                  Settings
                </Button>
              ) : null}
              {data.ended_at ? null : (
                <Button variant="outlined" icon="link" onClick={() => setIsLinkOpen(true)}>
                  Link
                </Button>
              )}
              {data.hearing.case_id && !data.ended_at ? (
                <Button variant="outlined" icon="forum" onClick={() => setIsCrossStartOpen(true)}>
                  Cross Exam
                </Button>
              ) : null}
              {data.hearing.case_id ? (
                <Button
                  variant="outlined"
                  icon="gavel"
                  className="ml-auto"
                  onClick={() => setIsOrderOpen(true)}
                >
                  Order
                </Button>
              ) : null}
            </span>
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
          <LiveRoomProvider
            token={data.join_token}
            voiceModelLabel={data.live_voice_model_label ?? null}
            isEnded={Boolean(data.ended_at)}
          >
            <div className="flex flex-col gap-5">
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
                floor={data.floor}
                onPick={data.ended_at ? undefined : setPickedName}
              />
              <AttendanceList
                title="Respondent's Advocates"
                people={toPeople(data.respondent_advocates)}
                attendance={onSide("respondent")}
                floor={data.floor}
                onPick={data.ended_at ? undefined : setPickedName}
              />
              {data.ended_at ? null : (
                <p className="text-body-small text-on-surface-variant" aria-live="polite">
                  {data.floor
                    ? `Called on: ${data.floor.name} (their screen shows it${data.floor.ends_at ? ", with the time left" : ""}). Click the name for more time or to end the call.`
                    : "Click the name of an advocate who has joined (green) to call on them, with a time limit: their screen highlights their name and counts down."}
                </p>
              )}
              <ErrorNotice error={callOn.error} title="Couldn't call on the advocate" />
              {pickedName && !data.ended_at ? (
                <CallOnDialog
                  name={pickedName}
                  floor={data.floor}
                  isSaving={callOn.isPending}
                  onSave={(body) => callOn.mutate(body)}
                  onClose={() => {
                    setPickedName(null);
                    callOn.reset();
                  }}
                />
              ) : null}
              {data.hearing.case_id && !data.ended_at ? (
                <HearingRetrievalSettings
                  isOpen={isSettingsOpen}
                  onClose={() => setIsSettingsOpen(false)}
                  saved={data.retrieval}
                  save={(settings) => courtRoomApi.saveRetrieval(data.hearing.id, settings)}
                  onSaved={(result) =>
                    queryClient.setQueryData<CourtRoomHearing>(
                      courtRoomKeys.hearing(data.hearing.id),
                      (current) => (current ? { ...current, retrieval: result } : current),
                    )
                  }
                />
              ) : null}
              {data.hearing.case_id ? (
                <ArgumentsBox
                  token={data.join_token}
                  liveModelLabel={data.live_dictation_model_label ?? null}
                  viewerSide="bench"
                  isLead
                  isOrderOpen={isOrderOpen}
                  onOrderClose={() => setIsOrderOpen(false)}
                />
              ) : null}
              <LiveRoom
                viewerName={data.hearing.judges.find((judge) => judge.is_lead)?.name ?? ""}
                viewerSide="bench"
                photos={data.advocate_photos}
              />
              <LiveSpeaking
                isChiming
                token={data.join_token}
                viewerName={data.hearing.judges.find((judge) => judge.is_lead)?.name ?? ""}
              />
              <BenchQuestions
                token={data.join_token}
                advocates={[...data.petitioner_advocates, ...data.respondent_advocates]}
                calledOn={data.floor?.name ?? null}
                viewer={{
                  name: data.hearing.judges.find((judge) => judge.is_lead)?.name ?? "",
                  side: "bench",
                }}
                liveModelLabel={data.live_dictation_model_label ?? null}
                isEnded={Boolean(data.ended_at)}
              />
              {data.hearing.case_id ? <CaseDocuments token={data.join_token} /> : null}
              {data.cross_exam && !data.ended_at ? (
                <CrossExamWindow
                  token={data.join_token}
                  exam={data.cross_exam}
                  viewerName={leadName}
                  liveModelLabel={data.live_dictation_model_label ?? null}
                  isOpen={!data.cross_exam.ended_at && dismissedExamId !== data.cross_exam.id}
                  onClose={() => setDismissedExamId(data.cross_exam?.id ?? null)}
                />
              ) : null}
              {isCrossStartOpen && !data.ended_at ? (
                <CrossExamStartDialog
                  hearing={data}
                  onClose={() => setIsCrossStartOpen(false)}
                  onOpenWindow={() => {
                    setIsCrossStartOpen(false);
                    setDismissedExamId(null);
                  }}
                />
              ) : null}
              <HearingPromptNote />
            </div>
          </LiveRoomProvider>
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
      {data && isLinkOpen && !data.ended_at ? (
        <Dialog
          isOpen
          onClose={() => setIsLinkOpen(false)}
          title="Link to join"
          variant="wide"
          actions={
            <Button variant="text" onClick={() => setIsLinkOpen(false)}>
              Close
            </Button>
          }
        >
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
        </Dialog>
      ) : null}
      {data && isCaseDetailsOpen ? (
        <CaseDetailsDialog
          detail={{
            caseNo: data.hearing.case_no,
            caseName: data.case_name,
            petitioners: data.petitioners,
            respondents: data.respondents,
            keyIssues: data.key_issues,
            description: data.case_description,
          }}
          isOpen
          onClose={() => setIsCaseDetailsOpen(false)}
        />
      ) : null}
    </>
  );
}
