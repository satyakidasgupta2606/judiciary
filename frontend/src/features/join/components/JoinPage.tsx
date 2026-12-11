import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sendEmailVerification, signOut } from "firebase/auth";
import { useState } from "react";
import { useParams } from "react-router";
import { useAuth } from "@/features/auth/hooks";
import { ArgumentsBox } from "@/features/court-room/components/ArgumentsBox";
import { CaseDocuments } from "@/features/court-room/components/CaseDocuments";
import { HearingConversation } from "@/features/court-room/components/HearingConversation";
import { formatLongDate, formatTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { auth } from "@/shared/lib/firebase";
import { ApiError } from "@/shared/lib/apiError";
import { joinApi, joinKeys, type JoinInfo } from "../api";

const SIDE_LABEL: Record<JoinInfo["me"]["side"], string> = {
  bench: "on the bench",
  petitioner: "advocate for the petitioner",
  respondent: "advocate for the respondent",
};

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
export function JoinPage() {
  const { token = "" } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const info = useQuery({
    queryKey: joinKeys.info(token),
    queryFn: ({ signal }) => joinApi.info(token, signal),
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => joinApi.join(token),
    onSuccess: (data) => queryClient.setQueryData(joinKeys.info(token), data),
  });
  const data = info.data;
  const errorCode = info.error instanceof ApiError ? info.error.code : null;
  const hasJoined = Boolean(data?.joined.includes(data.me.name));

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 px-4 py-8">
      <header className="flex items-center gap-3">
        <Icon name="balance" className="size-8 text-primary" />
        <h1 className="flex-1 text-headline-small">Hearing</h1>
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
        <>
          <Card variant="outlined" className="flex flex-col gap-3 p-5">
            <div className="flex flex-col gap-1">
              <p className="text-title-large">{data.case_no}</p>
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
              <p className="text-body-medium text-on-surface-variant">
                Bench:{" "}
                {data.bench.map((name) => (name === data.lead_judge ? `${name} (Lead)` : name)).join(", ")}
              </p>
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
          {data.case_id ? (
            <ArgumentsBox token={token} liveModelLabel={data.live_dictation_model_label ?? null} />
          ) : null}
          <HearingConversation token={token} isEnded={Boolean(data.ended_at)} />
          {data.case_id ? <CaseDocuments token={token} /> : null}
        </>
      ) : null}
    </main>
  );
}
