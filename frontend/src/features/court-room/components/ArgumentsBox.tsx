import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type SyntheticEvent } from "react";
import { joinApi, joinKeys, type CourtArgument } from "@/features/join/api";
import { formatTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { Notice } from "@/shared/components/Notice";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { useArgumentRecorder } from "@/shared/hooks/useArgumentRecorder";
import { useDictation } from "@/shared/hooks/useDictation";
import { useLiveDictation } from "@/shared/hooks/useLiveDictation";
import { cn } from "@/shared/lib/cn";

const REFRESH_MS = 5_000;
const ARGUMENT_MAX_CHARS = 20_000;
const LANGUAGES = [
  { value: "en-IN", label: "English (India)" },
  { value: "hi-IN", label: "Hindi" },
];
const SIDE_LABEL: Record<CourtArgument["author_side"], string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
};

const ENGINE_KEY = "judiciary.dictation_engine"; // "browser" | "live": a UI preference only
type Engine = "browser" | "live";

function readEngine(): Engine {
  try {
    return localStorage.getItem(ENGINE_KEY) === "live" ? "live" : "browser";
  } catch {
    return "browser"; // storage disabled
  }
}

function writeEngine(engine: Engine) {
  try {
    localStorage.setItem(ENGINE_KEY, engine);
  } catch {
    /* storage disabled */
  }
}

const localTime = (iso: string) => formatTime(new Date(iso).toTimeString().slice(0, 5));

/** Plays an argument's recording: fetched when first asked for (it needs the sign-in). */
function Recording({ token, argumentId }: { token: string; argumentId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const load = useMutation({
    mutationFn: () => joinApi.argumentAudio(token, argumentId),
    onSuccess: ({ blob }) => setUrl(URL.createObjectURL(blob)),
  });
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);

  if (url) {
    // The argument's text is shown just above: it is the recording's transcript.
    return <audio controls autoPlay src={url} className="h-9 w-full max-w-md" aria-label="Recording" />;
  }
  return (
    <span className="flex flex-col items-start gap-1">
      <Button variant="text" icon="playArrow" isLoading={load.isPending} onClick={() => load.mutate()}>
        Play recording
      </Button>
      <ErrorNotice error={load.error} title="Couldn't play the recording" />
    </span>
  );
}

/**
 * Arguments in the hearing: each judge or advocate dictates (recorded) or types, and saves.
 * Arguments are kept as they are made; when the Lead Judge ends the hearing they are merged,
 * in time order, into one record in the case's Court Proceedings.
 */
export function ArgumentsBox({
  token,
  liveModelLabel = null,
}: {
  token: string;
  /** The Live Transcribe model in the master; null: only the browser's dictation is offered. */
  liveModelLabel?: string | null;
}) {
  const queryClient = useQueryClient();
  const recorded = useQuery({
    queryKey: joinKeys.arguments(token),
    queryFn: ({ signal }) => joinApi.arguments(token, signal),
    refetchInterval: REFRESH_MS,
  });
  const [draft, setDraft] = useState("");
  const [language, setLanguage] = useState("en-IN");
  const recorder = useArgumentRecorder();
  const [engine, setEngine] = useState<Engine>(readEngine);
  const addWords = (text: string) =>
    setDraft((current) => (current.trim() ? `${current.trimEnd()} ${text}` : text));
  const browserDictation = useDictation(addWords, language);
  const liveDictation = useLiveDictation(token, addWords);
  const isLive = engine === "live" && liveModelLabel !== null;
  const dictation = isLive ? liveDictation : { ...browserDictation, isFinishing: false };
  const save = useMutation({
    mutationFn: async (text: string) => {
      const audio = await recorder.finish();
      return joinApi.addArgument(token, { id: crypto.randomUUID(), text, audio });
    },
    onSuccess: (data) => {
      queryClient.setQueryData(joinKeys.arguments(token), data);
      setDraft("");
    },
  });
  const items = recorded.data?.items ?? [];
  const endedAt = recorded.data?.ended_at ?? null;

  function toggleDictation() {
    if (dictation.isListening) {
      dictation.stop();
      recorder.pause();
    } else {
      dictation.start();
      void recorder.resume();
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || save.isPending) return;
    dictation.stop();
    save.mutate(text);
  }

  return (
    <section aria-label="Arguments" className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">Arguments</h3>
      <ErrorNotice error={recorded.error} title="Couldn't load the arguments" />
      {items.length ? (
        <ol className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-medium border border-outline-variant p-3">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-1">
              <span className="text-label-medium text-on-surface-variant">
                {localTime(item.created_at)} · {item.author_name} · {SIDE_LABEL[item.author_side]}
              </span>
              <p className="text-body-large whitespace-pre-wrap">{item.text}</p>
              {item.has_audio ? <Recording token={token} argumentId={item.id} /> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {endedAt ? (
        <Notice tone="info" title={`Hearing ended at ${localTime(endedAt)}`}>
          {recorded.data?.record_filename
            ? `All arguments were merged, in time order, into Court Proceedings as “${recorded.data.record_filename}”.`
            : "No arguments were made."}
        </Notice>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
          <TextArea
            label="Your argument"
            rows={4}
            maxLength={ARGUMENT_MAX_CHARS}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            supportingText={`Speak with the microphone (your voice is recorded with it) or type; check the words, then save. When the Lead Judge ends the hearing, all arguments go into the court proceedings.${isLive ? ` Dictation by ${liveModelLabel} is charged to the Lead Judge.` : ""}`}
          />
          {dictation.isListening ? (
            <p aria-live="polite" className="flex items-center gap-2 text-body-medium text-primary">
              <span className="size-2.5 animate-pulse rounded-full bg-error motion-reduce:animate-none" />
              {dictation.isFinishing ? "Writing down the last words…" : "Listening and recording…"}
              {dictation.interim ? (
                <span className="text-on-surface-variant italic"> {dictation.interim}</span>
              ) : null}
            </p>
          ) : null}
          {dictation.error ? <p className="text-body-small text-error">{dictation.error}</p> : null}
          <ErrorNotice error={save.error} title="Couldn't save the argument" />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={dictation.isListening ? "filled" : "tonal"}
              icon={dictation.isListening ? "stopCircle" : "mic"}
              className={cn(dictation.isListening && "bg-error text-on-error")}
              disabled={dictation.isFinishing}
              disabledReason={
                dictation.isSupported
                  ? null
                  : isLive
                    ? "This browser can't stream the microphone"
                    : "Dictation needs Chrome, Edge or Safari"
              }
              onClick={toggleDictation}
            >
              {dictation.isListening ? "Stop" : "Dictate"}
            </Button>
            {liveModelLabel ? (
              <div className="w-72">
                <SelectField
                  label="Dictate with"
                  value={isLive ? "live" : "browser"}
                  disabled={dictation.isListening}
                  onChange={(event) => {
                    const next = event.target.value as Engine;
                    setEngine(next);
                    writeEngine(next);
                  }}
                >
                  <option value="browser">The browser (free)</option>
                  <option value="live">{liveModelLabel} (charged)</option>
                </SelectField>
              </div>
            ) : null}
            {isLive ? null : (
              <div className="w-48">
                <SelectField
                  label="Speaking in"
                  value={language}
                  disabled={dictation.isListening}
                  onChange={(event) => setLanguage(event.target.value)}
                >
                  {LANGUAGES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </SelectField>
              </div>
            )}
            <span className="flex-1" />
            <Button
              type="submit"
              icon="save"
              isLoading={save.isPending}
              disabledReason={
                dictation.isFinishing
                  ? "Writing down the last words…"
                  : draft.trim()
                    ? null
                    : "Speak or type the argument first"
              }
            >
              Save argument
            </Button>
          </div>
          {!dictation.isSupported && !isLive ? (
            <p className="flex items-center gap-1 text-body-small text-on-surface-variant">
              <Icon name="info" className="size-4" /> This browser can't take dictation; type instead, or use
              Chrome, Edge or Safari.
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
