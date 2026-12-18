import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "@/shared/components/Icon";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { useArgumentRecorder } from "@/shared/hooks/useArgumentRecorder";
import { useDictation } from "@/shared/hooks/useDictation";
import { useLiveDictation } from "@/shared/hooks/useLiveDictation";
import { useMeta } from "@/shared/hooks/useMeta";
import { cn } from "@/shared/lib/cn";
import { MicMenu } from "./MicMenu";
import { ModelMenu } from "./ModelMenu";

const LANGUAGES = [
  { value: "en-IN", label: "English (India)" },
  { value: "hi-IN", label: "Hindi" },
];

const ENGINE_KEY = "judiciary.dictation_engine"; // "browser" | "live": a UI preference only
type Engine = "browser" | "live";
const LIVE_TEXT_EVERY_MS = 1_000; // how often the words so far are sent while speaking
const AI_MODEL_KEY = "judiciary.argue_model"; // the model the AI buttons use: a UI preference

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage disabled
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
}

/** What the AI button does here. */
export type ComposerAi = {
  /** The model picker's label: "Argue with", "Ask with", "Draft with". */
  modelLabel: string;
  /** The button's label while it works: "Arguing…", "Asking…", "Drafting…". */
  pendingLabel: string;
  title: string;
  errorTitle: string;
  /** Runs the AI with the chosen model. Text returned goes into the box to check and edit
   *  (a draft); null: the AI's words were posted directly. */
  run: (modelId: string) => Promise<string | null>;
  disabledReason?: string | null;
};

/** The composer's parts, for a custom `layout`. */
export type ComposerParts = {
  textBox: ReactNode;
  /** Listening…, dictation errors, failures. */
  notices: ReactNode;
  /** Human, Dictate with / Speaking in, and the submit button (with `extra`). */
  humanRow: ReactNode;
  /** AI and its model; null without `ai`. With the bubble style: only `aiExtra` (the AI and its
   *  model are in `aiBox`). */
  aiRow: ReactNode;
  /** The bubble style's box where the AI writes, with Ask with ▾ and AI inside; null otherwise. */
  aiBox: ReactNode;
  /** " Dictation by <model> is charged to the Lead Judge." while that model is chosen; else "". */
  liveNote: string;
};

/**
 * The Court Room's Human/AI row: a text box; Human dictates into it (the browser's dictation,
 * or the paid live model), with the voice recorded when `isRecorded`; AI (with its model)
 * posts directly or drafts into the box; then the submit button, and `extra` beside it.
 */
export function HumanAiComposer({
  token,
  liveModelLabel,
  textLabel,
  supportingText,
  maxLength,
  rows = 4,
  isRecorded = false,
  submitLabel,
  submitIcon = "send",
  submitDisabledReason = null,
  submitErrorTitle,
  onSubmit,
  ai,
  before,
  extra,
  beforeSubmit,
  aiExtra,
  onLiveText,
  draftStyle = "field",
  draftCaption = "Not sent yet",
  layout,
}: {
  token: string;
  liveModelLabel: string | null;
  textLabel: string;
  supportingText: string;
  maxLength: number;
  rows?: number;
  isRecorded?: boolean;
  submitLabel: string;
  submitIcon?: IconName;
  submitDisabledReason?: string | null;
  submitErrorTitle: string;
  onSubmit: (text: string, audio: Blob | null) => Promise<unknown>;
  ai?: ComposerAi | undefined;
  /** Fields shown before the text box (e.g. who a question is for). */
  before?: ReactNode;
  /** Buttons right of the submit button. */
  extra?: ReactNode;
  /** Shown just before the submit button (e.g. who a question is for). */
  beforeSubmit?: ReactNode;
  /** Shown after the AI button and its model (e.g. who the AI's question is for). */
  aiExtra?: ReactNode;
  /** Called about once a second with the words so far, from pressing Human until submitting
   *  ("" if the box is emptied): they are shown live to the others in the hearing. */
  onLiveText?: ((text: string) => void) | undefined;
  /** "bubble": a message box, always there (like Claude's): type or dictate with the microphone
   *  inside it (its ▾ chooses how), ↵ or Enter sends; no Human or submit button outside it.
   *  "field" (default): a text field with the row of buttons. */
  draftStyle?: "field" | "bubble";
  /** The bubble's placeholder, e.g. "Ask a question or make a comment…". */
  draftCaption?: string;
  /** Arranges the parts differently (e.g. Human under one window, AI under another). */
  layout?: (parts: ComposerParts) => ReactNode;
}) {
  const [draft, setDraft] = useState("");
  const isBubble = draftStyle === "bubble";
  const [language, setLanguage] = useState("en-IN");
  const recorder = useArgumentRecorder();
  const [engine, setEngine] = useState<Engine>(() =>
    readStored(ENGINE_KEY) === "live" ? "live" : "browser",
  );
  const addWords = (text: string) =>
    setDraft((current) => (current.trim() ? `${current.trimEnd()} ${text}` : text));
  const browserDictation = useDictation(addWords, language);
  const liveDictation = useLiveDictation(token, addWords);
  const isLive = engine === "live" && liveModelLabel !== null;
  const dictation = isLive ? liveDictation : { ...browserDictation, isFinishing: false };
  const liveNote = isLive ? ` Dictation by ${liveModelLabel} is charged to the Lead Judge.` : "";

  const meta = useMeta();
  const chatModels = meta.data?.models ?? [];
  const [chosenModel, setChosenModel] = useState<string | null>(() => readStored(AI_MODEL_KEY));
  const modelId = chatModels.some((model) => model.id === chosenModel)
    ? (chosenModel ?? "")
    : (meta.data?.default_model_id ?? "");

  // Live words: from pressing Human until the text is submitted (or emptied), the words so far
  // go to `onLiveText` about once a second, only when they changed.
  const liveText = `${draft}${dictation.interim ? ` ${dictation.interim}` : ""}`.trim();
  const live = useRef({ isSharing: false, lastSent: "", text: "", send: onLiveText });
  useEffect(() => {
    live.current.text = liveText;
    live.current.send = onLiveText;
  });
  useEffect(() => {
    if (dictation.isListening && live.current.send) live.current.isSharing = true;
  }, [dictation.isListening]);
  const hasLive = Boolean(onLiveText);
  useEffect(() => {
    if (!hasLive) return;
    const state = live.current;
    const timer = window.setInterval(() => {
      if (!state.isSharing || state.text === state.lastSent) return;
      state.lastSent = state.text;
      state.send?.(state.text);
      if (!state.text) state.isSharing = false;
    }, LIVE_TEXT_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      if (state.isSharing) state.send?.(""); // leaving the page mid-speech
      state.isSharing = false;
    };
  }, [hasLive]);

  const submit = useMutation({
    mutationFn: async (text: string) => onSubmit(text, isRecorded ? await recorder.finish() : null),
    onSuccess: () => {
      setDraft("");
      live.current.isSharing = false; // saved: the server ends the live words
      live.current.lastSent = "";
    },
  });
  const runAi = useMutation({
    mutationFn: (id: string) => (ai ? ai.run(id) : Promise.resolve(null)),
    onSuccess: (text) => {
      if (text) setDraft(text); // a draft to check and edit
    },
  });

  function toggleDictation() {
    if (dictation.isListening) {
      dictation.stop();
      if (isRecorded) recorder.pause();
    } else {
      dictation.start();
      if (isRecorded) void recorder.resume();
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || submit.isPending || submitDisabledReason) return;
    dictation.stop();
    submit.mutate(text);
  }

  const micDisabledReason = dictation.isSupported
    ? null
    : isLive
      ? "This browser can't stream the microphone"
      : "Dictation needs Chrome, Edge or Safari";
  const engines = [
    { value: "browser", label: "The browser (free)" },
    ...(liveModelLabel ? [{ value: "live", label: `${liveModelLabel} (charged)` }] : []),
  ];
  const isSubmitBlocked = Boolean(submitDisabledReason) || dictation.isFinishing || !draft.trim();
  const textBox = isBubble ? (
    // Always there, like a message box: type, or dictate with the microphone; ↵ (or Enter) sends.
    <div className="flex flex-col gap-1 rounded-large bg-surface-container-highest p-3 ring-1 ring-outline-variant focus-within:ring-2 focus-within:ring-primary">
      <textarea
        aria-label={textLabel}
        rows={2}
        maxLength={maxLength}
        value={draft}
        placeholder={dictation.isListening ? "Listening… speak" : draftCaption}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        className="[field-sizing:content] max-h-60 min-h-12 w-full resize-none bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
      />
      {dictation.interim ? (
        <p className="text-body-medium text-on-surface-variant italic">{dictation.interim}</p>
      ) : null}
      <div className="flex items-center justify-end gap-1">
        <MicMenu
          isListening={dictation.isListening}
          isBusy={dictation.isFinishing}
          disabledReason={micDisabledReason}
          onToggle={toggleDictation}
          engines={engines}
          engine={isLive ? "live" : "browser"}
          onEngine={(value) => {
            const next = value === "live" ? "live" : "browser";
            setEngine(next);
            writeStored(ENGINE_KEY, next);
          }}
          languages={isLive ? [] : LANGUAGES}
          language={language}
          onLanguage={setLanguage}
        />
        <button
          type="submit"
          aria-label={submitLabel}
          title={submitDisabledReason ?? (draft.trim() ? `${submitLabel} (Enter)` : "Speak or type first")}
          disabled={isSubmitBlocked || submit.isPending}
          className="ml-1 flex size-9 items-center justify-center rounded-medium bg-primary text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38"
        >
          <Icon name="keyboardReturn" className="size-5" />
        </button>
      </div>
    </div>
  ) : (
    <TextArea
      label={textLabel}
      rows={rows}
      maxLength={maxLength}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      supportingText={layout ? undefined : `${supportingText}${liveNote}`}
    />
  );
  const notices = (
    <>
      {dictation.isListening && !isBubble ? (
        <p aria-live="polite" className="flex items-center gap-2 text-body-medium text-primary">
          <span className="size-2.5 animate-pulse rounded-full bg-error motion-reduce:animate-none" />
          {isRecorded ? "Listening and recording…" : "Listening…"}
          {dictation.interim ? (
            <span className="text-on-surface-variant italic"> {dictation.interim}</span>
          ) : null}
        </p>
      ) : null}
      {dictation.error ? <p className="text-body-small text-error">{dictation.error}</p> : null}
      <ErrorNotice error={submit.error} title={submitErrorTitle} />
      {ai ? <ErrorNotice error={runAi.error} title={ai.errorTitle} /> : null}
      {!dictation.isSupported && !isLive ? (
        <p className="flex items-center gap-1 text-body-small text-on-surface-variant">
          <Icon name="info" className="size-4" /> This browser can&apos;t take dictation; type instead, or use
          Chrome, Edge or Safari.
        </p>
      ) : null}
    </>
  );
  const humanControls = (
    <>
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
        title="Speak: your words are typed into the box, to check before you send"
        onClick={toggleDictation}
      >
        {dictation.isListening ? "Stop" : "Human"}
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
              writeStored(ENGINE_KEY, next);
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
    </>
  );
  const submitControls = (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {beforeSubmit}
      <Button
        type="submit"
        icon={submitIcon}
        isLoading={submit.isPending}
        disabledReason={
          submitDisabledReason ??
          (dictation.isFinishing
            ? "Writing down the last words…"
            : draft.trim()
              ? null
              : "Speak or type first")
        }
      >
        {submitLabel}
      </Button>
      {extra}
    </div>
  );
  const aiControls = ai ? (
    <>
      <Button
        type="button"
        variant="tonal"
        icon="smartToy"
        isLoading={runAi.isPending}
        disabledReason={
          ai.disabledReason ?? (modelId ? null : "No chat model is enabled; an admin enables one in Master")
        }
        title={ai.title}
        onClick={() => runAi.mutate(modelId)}
      >
        {runAi.isPending ? ai.pendingLabel : "AI"}
      </Button>
      {chatModels.length ? (
        <div className="w-64">
          <SelectField
            label={ai.modelLabel}
            value={modelId}
            disabled={runAi.isPending}
            onChange={(event) => {
              setChosenModel(event.target.value);
              writeStored(AI_MODEL_KEY, event.target.value);
            }}
          >
            {chatModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
            ))}
          </SelectField>
        </div>
      ) : null}
      {aiExtra}
    </>
  ) : null;
  const aiDisabledReason = ai
    ? (ai.disabledReason ?? (modelId ? null : "No chat model is enabled; an admin enables one in Master"))
    : null;
  const aiBox =
    ai && isBubble ? (
      // The last box in the AI judge window: where the AI writes, with its model and AI inside.
      <div className="flex flex-col gap-1 rounded-large bg-surface-container-highest p-3 ring-1 ring-outline-variant">
        {runAi.isPending ? (
          <p aria-live="polite" className="flex min-h-12 items-center gap-2 text-body-large text-primary">
            <span className="size-2.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
            {ai.pendingLabel}
          </p>
        ) : (
          <p className="min-h-12 text-body-large text-on-surface-variant">{ai.title}</p>
        )}
        <div className="flex items-center justify-end gap-1">
          <ModelMenu
            label={ai.modelLabel}
            models={chatModels}
            value={modelId}
            isDisabled={runAi.isPending}
            onChange={(id) => {
              setChosenModel(id);
              writeStored(AI_MODEL_KEY, id);
            }}
          />
          <button
            type="button"
            aria-label="AI"
            title={aiDisabledReason ?? ai.title}
            disabled={Boolean(aiDisabledReason) || runAi.isPending}
            className="ml-1 flex h-9 items-center gap-1 rounded-medium bg-primary px-3 text-label-large text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38"
            onClick={() => runAi.mutate(modelId)}
          >
            <Icon name="smartToy" className="size-5" />
            AI
          </button>
        </div>
      </div>
    ) : null;
  const humanRow = isBubble ? (
    beforeSubmit ? (
      <div className="flex flex-wrap items-center gap-2">{beforeSubmit}</div>
    ) : null
  ) : (
    <div className="flex flex-wrap items-center gap-2">
      {humanControls}
      {submitControls}
    </div>
  );
  const aiRow = aiControls ? <div className="flex flex-wrap items-center gap-2">{aiControls}</div> : null;

  return (
    <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
      {before}
      {layout ? (
        layout({
          textBox,
          notices,
          humanRow,
          aiRow: isBubble ? (
            aiExtra ? (
              <div className="flex flex-wrap items-center gap-2">{aiExtra}</div>
            ) : null
          ) : (
            aiRow
          ),
          aiBox,
          liveNote,
        })
      ) : (
        <>
          {textBox}
          {notices}
          <div className="flex flex-wrap items-center gap-2">
            {humanControls}
            {aiControls}
            {submitControls}
          </div>
        </>
      )}
    </form>
  );
}
