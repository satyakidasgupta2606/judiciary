import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import type { CourtArgument } from "@/features/join/api";
import {
  CrossExamTranscript,
  type CrossExamLive,
} from "@/features/court-room/components/CrossExamTranscript";
import { emitLiveEvent, type LiveEvent } from "@/features/court-room/liveBus";
import { useAiVoice } from "@/features/court-room/useAiVoice";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { TextArea } from "@/shared/components/TextArea";
import { useDictation } from "@/shared/hooks/useDictation";
import { readSseJson } from "@/shared/lib/sse";
import { witnessLinkApi, witnessLinkKeys, type WitnessView } from "../api";

const ANSWER_MAX_CHARS = 20_000;
const RECONNECT_MS = [2_000, 5_000, 10_000, 30_000];

type WitnessEvent =
  | LiveEvent
  | { type: "argument"; argument: CourtArgument }
  | { type: "cross_exam" }
  | { type: "ended" }
  | { type: "speaking"; name: string; text: string | null; is_ai?: boolean };

/** The witness's stream: their cross-examination's questions, answers and the AI's voice. */
function useWitnessEvents(token: string, isRunning: boolean, onLive: (live: CrossExamLive) => void) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isRunning) return;
    const controller = new AbortController();
    const isStopped = () => controller.signal.aborted; // read afresh each time
    let attempt = 0;
    const apply = (event: WitnessEvent) => {
      switch (event.type) {
        case "voice":
        case "hello":
          emitLiveEvent(token, event);
          break;
        case "argument":
          queryClient.setQueryData<WitnessView>(witnessLinkKeys.view(token), (view) =>
            view
              ? {
                  ...view,
                  items: [...view.items.filter((item) => item.id !== event.argument.id), event.argument].sort(
                    (a, b) => a.created_at.localeCompare(b.created_at),
                  ),
                }
              : view,
          );
          break;
        case "cross_exam":
        case "ended":
          void queryClient.invalidateQueries({ queryKey: witnessLinkKeys.view(token) });
          break;
        case "speaking":
          onLive(event.text ? { name: event.name, text: event.text, isAi: Boolean(event.is_ai) } : null);
          break;
      }
    };
    async function run() {
      while (!isStopped()) {
        try {
          const body = await witnessLinkApi.events(token, controller.signal);
          if (attempt > 0) void queryClient.invalidateQueries({ queryKey: witnessLinkKeys.view(token) });
          attempt = 0;
          for await (const event of readSseJson<WitnessEvent>(body)) apply(event);
        } catch {
          if (isStopped()) return;
        }
        const wait = RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)];
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    void run();
    return () => controller.abort();
  }, [token, isRunning, queryClient, onLive]);
}

/** The witness's answer: typed, or spoken with the microphone (the browser's dictation). */
function AnswerBox({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const dictation = useDictation(
    (words) => setText((current) => (current.trim() ? `${current.trimEnd()} ${words}` : words)),
    "en-IN",
  );
  const send = useMutation({
    mutationFn: (answer: string) => witnessLinkApi.answer(token, { id: crypto.randomUUID(), text: answer }),
    onSuccess: (view) => {
      queryClient.setQueryData(witnessLinkKeys.view(token), view);
      setText("");
    },
  });
  const shown = `${text}${dictation.interim ? ` ${dictation.interim}` : ""}`;
  const submit = () => {
    dictation.stop();
    if (shown.trim()) send.mutate(shown.trim());
  };

  return (
    <div className="flex flex-col gap-2">
      <TextArea
        label="Your answer"
        rows={3}
        maxLength={ANSWER_MAX_CHARS}
        value={shown}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
        supportingText="Answer in your own words. Enter sends it; Shift+Enter starts a new line."
      />
      <div className="flex flex-wrap items-center gap-2">
        {dictation.isSupported ? (
          <Button
            variant={dictation.isListening ? "filled" : "outlined"}
            icon="mic"
            onClick={() => (dictation.isListening ? dictation.stop() : dictation.start())}
          >
            {dictation.isListening ? "Stop speaking" : "Speak"}
          </Button>
        ) : null}
        <Button
          variant="filled"
          icon="send"
          isLoading={send.isPending}
          disabled={!shown.trim()}
          onClick={submit}
        >
          Send answer
        </Button>
        {dictation.isListening ? (
          <span className="text-body-small text-primary" aria-live="polite">
            Listening…
          </span>
        ) : null}
      </div>
      {dictation.error ? <p className="text-body-small text-error">{dictation.error}</p> : null}
      <ErrorNotice error={send.error} title="Couldn't send the answer" />
    </div>
  );
}

/**
 * The witness's page in a cross-examination, opened from the link the Lead Judge sent (no
 * sign-in): the questions as they are put (the AI's read aloud), and a box to answer in their
 * own words. There is no AI here: a witness's answers are their own.
 */
export function WitnessPage() {
  const { token = "" } = useParams();
  const view = useQuery({
    queryKey: witnessLinkKeys.view(token),
    queryFn: ({ signal }) => witnessLinkApi.view(token, signal),
  });
  const [live, setLive] = useState<CrossExamLive>(null);
  const data = view.data;
  const isRunning = Boolean(data?.is_running);
  useWitnessEvents(token, isRunning, setLive);
  const voice = useAiVoice(token);

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 expanded:p-8">
      <header className="flex items-center gap-3">
        <Icon name="balance" className="size-7 text-primary" />
        <h1 className="flex-1 text-headline-small">Cross-examination</h1>
        <IconButton
          icon={voice.isOn ? "volumeUp" : "volumeOff"}
          label={voice.isOn ? "The AI's voice is on: turn it off" : "The AI's voice is off: turn it on"}
          aria-pressed={voice.isOn}
          onClick={voice.toggle}
        />
      </header>
      {view.isPending ? <LoadingState label="Opening…" /> : null}
      <ErrorNotice error={view.error} title="Can't open this page" />
      {data ? (
        <Card variant="outlined" className="flex flex-col gap-3 p-5">
          <div>
            <p className="text-title-large">{data.witness_name}</p>
            <p className="text-body-medium text-on-surface-variant">
              {[data.case_no, data.court, data.court_no ? `Court No ${data.court_no}` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="text-body-medium">
              Cross-examined by <strong>{data.examiner_name}</strong>, for the {data.examiner_side}.
            </p>
          </div>
          {voice.isTapNeeded ? (
            <Button variant="tonal" icon="volumeUp" onClick={voice.resume}>
              Turn on sound to hear the questions
            </Button>
          ) : null}
          <CrossExamTranscript
            items={data.items}
            live={live}
            emptyText="Wait for the first question. It appears here (and is read aloud if the AI asks it)."
          />
          {isRunning ? (
            <AnswerBox token={token} />
          ) : (
            <Notice tone="info" title="The cross-examination has ended">
              Thank you. You can close this page.
            </Notice>
          )}
        </Card>
      ) : null}
    </main>
  );
}
