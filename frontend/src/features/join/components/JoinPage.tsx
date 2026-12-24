import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sendEmailVerification, signOut } from "firebase/auth";
import { useState } from "react";
import { useParams } from "react-router";
import { useAuth } from "@/features/auth/hooks";
import { ArgumentsBox } from "@/features/court-room/components/ArgumentsBox";
import { CaseDetailsDialog } from "@/features/court-room/components/CaseDetailsDialog";
import { CaseDocuments } from "@/features/court-room/components/CaseDocuments";
import { BenchQuestions } from "@/features/court-room/components/BenchQuestions";
import { LiveSpeaking } from "@/features/court-room/components/LiveSpeaking";
import { CrossExamWindow } from "@/features/court-room/components/CrossExamWindow";
import { HearingRetrievalSettings } from "@/features/court-room/components/HearingRetrievalSettings";
import type { Attendee } from "@/features/court-room/types";
import { describeTimeLeft, useCountdown } from "@/features/court-room/countdown";
import { useHearingEvents } from "@/features/court-room/useHearingEvents";
import { formatLongDate, formatTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { auth } from "@/shared/lib/firebase";
import { ApiError } from "@/shared/lib/apiError";
import { joinApi, joinKeys, type JoinInfo } from "../api";
import { HearingPromptNote } from "@/features/court-room/components/HearingPromptNote";
import { LiveRoom, LiveRoomProvider } from "@/features/court-room/components/LiveRoom";
import { PersonPhoto } from "@/features/court-room/components/PersonPhoto";

const SIDE_LABEL: Record<JoinInfo["me"]["side"], string> = {
  bench: "on the bench",
  petitioner: "advocate for the petitioner",
  respondent: "advocate for the respondent",
};

/** "Bench: A (Lead), B" or "Petitioner: C, D": those who have joined as green chips with the
 *  time ("Kapil Sibal · Joined 3:05 PM"), the rest as plain names. */
function NameList({
  label,
  names,
  attendance,
  lead,
  calledOn = null,
}: {
  label: string;
  names: string[];
  attendance: Attendee[];
  lead?: string;
  /** The advocate the Lead Judge has called on: marked, as in the Lead Judge's window. */
  calledOn?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-title-medium">
      <span className="text-on-surface-variant">{label}:</span>
      {names.length ? (
        names.map((name) => {
          const joined = attendance.find((attendee) => attendee.name === name);
          const text = `${name}${name === lead ? " (Lead)" : ""}`;
          const isCalled = name === calledOn;
          const calledMark = isCalled ? <span className="sr-only"> (called on by the bench)</span> : null;
          return joined ? (
            <span
              key={name}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-small bg-success-container px-3 text-label-large text-on-success-container",
                isCalled && "ring-3 ring-primary ring-offset-2 ring-offset-surface",
              )}
            >
              <Icon name={isCalled ? "recordVoiceOver" : "howToReg"} className="size-4" />
              <span>
                {text} · Joined {formatTime(new Date(joined.joined_at).toTimeString().slice(0, 5))}
              </span>
              {calledMark}
            </span>
          ) : (
            <span
              key={name}
              className={cn(
                isCalled &&
                  "inline-flex items-center gap-1 rounded-small px-2 ring-3 ring-primary ring-offset-2 ring-offset-surface",
              )}
            >
              {isCalled ? <Icon name="recordVoiceOver" className="size-4" /> : null}
              {text}
              <span className="sr-only"> (not joined)</span>
              {calledMark}
            </span>
          );
        })
      ) : (
        <span>—</span>
      )}
    </div>
  );
}

/** Asks the account to verify its email (the hearing recognises people by it), then retries. */
function VerifyEmail({ onVerified }: { onVerified: () => void }) {
  const { user } = useAuth();
  const [note, setNote] = useState<string | null>(null);
  const resend = useMutation({
    mutationFn: async () => {
      if (auth.currentUser) await sendEmailVerification(auth.currentUser);
    },
    onSuccess: () => setNote(`Sent. Check ${user?.email ?? "your inbox"}.`),
  });
  const check = useMutation({
    mutationFn: async () => {
      await auth.currentUser?.reload();
      await auth.currentUser?.getIdToken(true); // a fresh token carries email_verified
    },
    onSuccess: onVerified,
  });
  return (
    <Notice tone="info" title="Verify your email first">
      <span className="flex flex-col gap-2">
        <span>
          You're let in by your email ({user?.email}), so it must be verified. Open the link we emailed you,
          then tap "I've verified".
        </span>
        <span className="flex flex-wrap gap-2">
          <Button variant="tonal" isLoading={check.isPending} onClick={() => check.mutate()}>
            I've verified
          </Button>
          <Button variant="text" isLoading={resend.isPending} onClick={() => resend.mutate()}>
            Send again
          </Button>
        </span>
        {note ? <span>{note}</span> : null}
        <ErrorNotice error={resend.error ?? check.error} title="That didn't work" />
      </span>
    </Notice>
  );
}

/**
 * /join/<token>: the hearing page for its bench and advocates. Sign-in needed; you are let in
 * by your email as a judge on the bench or an advocate on the case. Here you join, take part
 * in the conversation with the AI, and read every case document.
 */
/** Your name when the bench has called on you: pulsing, with the time left (red once it's up). */
function CalledOnBadge({ name, endsAt }: { name: string; endsAt: string | null }) {
  const secondsLeft = useCountdown(endsAt);
  const isOver = secondsLeft !== null && secondsLeft <= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-medium px-3 py-1 text-title-large",
        isOver ? "bg-error text-on-error" : "bg-primary text-on-primary motion-safe:animate-pulse",
      )}
    >
      <Icon name="recordVoiceOver" className="size-6" />
      {name}
      {secondsLeft === null ? null : (
        <span className="text-title-medium tabular-nums">· {describeTimeLeft(secondsLeft)}</span>
      )}
      {isOver ? (
        <span className="sr-only" role="alert">
          Your time is up.
        </span>
      ) : null}
    </span>
  );
}

export function JoinPage() {
  const { token = "" } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [isCaseDetailsOpen, setIsCaseDetailsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isOrderOpen, setIsOrderOpen] = useState(false);
  // The cross-examination pop-up opens by itself when the Lead Judge starts one.
  const [dismissedExamId, setDismissedExamId] = useState<string | null>(null);
  const info = useQuery({
    queryKey: joinKeys.info(token),
    queryFn: ({ signal }) => joinApi.info(token, signal),
    retry: false,
  });
  // Pushed as they happen: who joins (names turn green), messages, arguments, the end.
  useHearingEvents(info.data ? token : null, { isEnded: Boolean(info.data?.ended_at) });
  const join = useMutation({
    mutationFn: () => joinApi.join(token),
    onSuccess: (data) => queryClient.setQueryData(joinKeys.info(token), data),
  });
  const data = info.data;
  const errorCode = info.error instanceof ApiError ? info.error.code : null;
  const hasJoined = Boolean(data?.joined.includes(data.me.name));

  return (
    <main className="mx-auto flex min-h-dvh max-w-[1100px] flex-col gap-6 px-4 py-8">
      <header className="flex items-center gap-3">
        <Icon name="balance" className="size-8 text-primary" />
        <h1 className="flex flex-1 flex-wrap items-baseline gap-x-3 text-headline-small">
          Hearing
          {data ? (
            data.floor?.name === data.me.name ? (
              // Called on by the Lead Judge (pushed): the name stands out until the call ends,
              // with the time left when the Lead Judge set a limit.
              <CalledOnBadge name={data.me.name} endsAt={data.floor.ends_at} />
            ) : (
              <span className="text-title-large text-primary">{data.me.name}</span>
            )
          ) : null}
          {data ? (
            <PersonPhoto
              token={token}
              name={data.me.name}
              judgeId={data.me.side === "bench" ? data.judge_photos[data.me.name] : undefined}
              lawyerId={data.me.side === "bench" ? undefined : data.advocate_photos[data.me.name]}
            />
          ) : null}
        </h1>
        {data?.floor && data.floor.name === data.me.name ? (
          <p className="sr-only" role="status">
            {data.floor.time_limit_minutes
              ? `The bench has called on you, for ${String(data.floor.time_limit_minutes)} minutes.`
              : "The bench has called on you."}
          </p>
        ) : null}
        {user ? (
          <span className="flex items-center gap-2 text-body-small text-on-surface-variant">
            {user.email}
            <Button variant="text" onClick={() => void signOut(auth)}>
              Sign out
            </Button>
          </span>
        ) : null}
      </header>
      {info.isPending ? <LoadingState label="Opening the hearing…" /> : null}
      {errorCode === "email_not_verified" ? (
        <VerifyEmail onVerified={() => void info.refetch()} />
      ) : (
        <ErrorNotice error={info.error} title="Can't open this hearing" />
      )}
      {errorCode === "not_on_hearing" ? (
        <p className="text-body-medium text-on-surface-variant">
          Signed in with the wrong account? Sign out above and sign in with the email the court has for you.
        </p>
      ) : null}
      {data ? (
        <LiveRoomProvider
          token={token}
          voiceModelLabel={data.live_voice_model_label ?? null}
          isEnded={Boolean(data.ended_at)}
        >
          <Card variant="outlined" className="flex flex-col gap-3 p-5">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="text-title-large">{data.case_no}</p>
                <Button variant="outlined" icon="article" onClick={() => setIsCaseDetailsOpen(true)}>
                  Case Details
                </Button>
                {data.case_id && !data.ended_at ? (
                  <Button variant="outlined" icon="tune" onClick={() => setIsSettingsOpen(true)}>
                    Settings
                  </Button>
                ) : null}
                {data.cross_exam && !data.cross_exam.ended_at && !data.ended_at ? (
                  <Button variant="outlined" icon="forum" onClick={() => setDismissedExamId(null)}>
                    Cross Exam
                  </Button>
                ) : null}
                {data.me.side === "bench" && data.case_id ? (
                  <Button
                    variant="outlined"
                    icon="gavel"
                    className="ml-auto"
                    onClick={() => setIsOrderOpen(true)}
                  >
                    Order
                  </Button>
                ) : null}
              </div>
              {data.case_name ? <p className="text-body-large">{data.case_name}</p> : null}
              <p className="text-body-medium font-bold">
                {[
                  data.court,
                  `Court No ${data.court_no}`,
                  `${formatLongDate(data.hearing_date)}, ${formatTime(data.start_time)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <NameList
                label="Bench"
                names={data.bench}
                attendance={data.attendance}
                lead={data.lead_judge}
              />
              <NameList
                label="Petitioner"
                names={data.petitioner_advocates}
                attendance={data.attendance}
                calledOn={data.floor?.name ?? null}
              />
              <NameList
                label="Respondent"
                names={data.respondent_advocates}
                attendance={data.attendance}
                calledOn={data.floor?.name ?? null}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-body-large">
                You are <strong>{data.me.name}</strong>, {SIDE_LABEL[data.me.side]}.
              </p>
              {data.ended_at ? (
                <span className="inline-flex items-center gap-2 rounded-small bg-surface-container-high px-3 py-2 text-label-large text-on-surface-variant">
                  <Icon name="gavel" className="size-4" /> Hearing ended
                </span>
              ) : hasJoined ? (
                <span className="inline-flex items-center gap-2 rounded-small bg-success-container px-3 py-2 text-label-large text-on-success-container">
                  <Icon name="howToReg" className="size-4" /> Joined
                </span>
              ) : (
                <Button icon="howToReg" isLoading={join.isPending} onClick={() => join.mutate()}>
                  Join
                </Button>
              )}
            </div>
            <ErrorNotice error={join.error} title="Couldn't join" />
          </Card>
          {data.case_id && !data.ended_at ? (
            <HearingRetrievalSettings
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              saved={data.retrieval}
              save={(settings) => joinApi.saveRetrieval(token, settings)}
              onSaved={(result) =>
                queryClient.setQueryData<JoinInfo>(joinKeys.info(token), (current) =>
                  current ? { ...current, retrieval: result } : current,
                )
              }
            />
          ) : null}
          {data.case_id ? (
            <ArgumentsBox
              token={token}
              liveModelLabel={data.live_dictation_model_label ?? null}
              viewerSide={data.me.side}
              viewerName={data.me.name}
              isOrderOpen={isOrderOpen}
              onOrderClose={() => setIsOrderOpen(false)}
            />
          ) : null}
          {isCaseDetailsOpen ? (
            <CaseDetailsDialog
              detail={{
                caseNo: data.case_no,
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
          {data.cross_exam && !data.ended_at ? (
            <CrossExamWindow
              token={token}
              exam={data.cross_exam}
              viewerName={data.me.name}
              liveModelLabel={data.live_dictation_model_label ?? null}
              isOpen={!data.cross_exam.ended_at && dismissedExamId !== data.cross_exam.id}
              onClose={() => setDismissedExamId(data.cross_exam?.id ?? null)}
            />
          ) : null}
          <LiveRoom viewerName={data.me.name} viewerSide={data.me.side} photos={data.advocate_photos} />
          <LiveSpeaking token={token} viewerName={data.me.name} isChiming={data.me.side === "bench"} />
          <BenchQuestions
            token={token}
            advocates={[...data.petitioner_advocates, ...data.respondent_advocates]}
            calledOn={data.floor?.name ?? null}
            viewer={data.me}
            liveModelLabel={data.live_dictation_model_label ?? null}
            isEnded={Boolean(data.ended_at)}
          />
          {data.case_id ? <CaseDocuments token={token} /> : null}
          <HearingPromptNote />
        </LiveRoomProvider>
      ) : null}
    </main>
  );
}
