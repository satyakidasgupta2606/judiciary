import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { IconName } from "@/shared/lib/iconPaths";
import {
  joinApi,
  joinKeys,
  type CourtArgument,
  type CourtArguments,
  type CourtSource,
} from "@/features/join/api";
import { formatTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Icon } from "@/shared/components/Icon";
import { Notice } from "@/shared/components/Notice";
import { PassagesSourceDialog } from "@/features/assistant/components/PassagesDialog";
import { PromptSourceDialog } from "@/features/assistant/components/PromptDialog";
import { useChimeSetting, playChime } from "../chime";
import { cn } from "@/shared/lib/cn";
import { IconButton } from "@/shared/components/IconButton";
import { AiBriefField } from "./AiBriefField";
import { HumanPointsField } from "./HumanPointsField";
import { CitesDialog } from "./CitesDialog";
import { HumanAiComposer } from "./HumanAiComposer";

const ARGUMENT_MAX_CHARS = 20_000;
const SIDE_LABEL: Record<CourtArgument["author_side"], string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
};

const lastAiArgumentKey = (token: string) => `judiciary.last_ai_argument.${token}`;

/** The last AI argument made from this browser in this hearing (for Prompt and Passage). */
function readLastAiArgument(token: string): string | null {
  try {
    return localStorage.getItem(lastAiArgumentKey(token));
  } catch {
    return null;
  }
}

function writeLastAiArgument(token: string, argumentId: string) {
  try {
    localStorage.setItem(lastAiArgumentKey(token), argumentId);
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

/** One argument (or part of the order) as recorded: time, who, By AI, the text or its state. */
function ArgumentItem({
  token,
  item,
  onCites,
  isFresh = false,
}: {
  token: string;
  item: CourtArgument;
  onCites: (sources: CourtSource[]) => void;
  isFresh?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex flex-col gap-1 rounded-small transition-colors duration-700 motion-reduce:transition-none",
        isFresh && "-mx-2 bg-primary/10 px-2 py-1 ring-2 ring-primary",
      )}
    >
      {isFresh ? <span className="sr-only">New argument.</span> : null}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-title-medium font-semibold text-on-surface">
        {localTime(item.created_at)} · {item.author_name} · {SIDE_LABEL[item.author_side]}
        {item.is_ai ? (
          <span className="inline-flex items-center gap-1 rounded-small bg-secondary-container px-2 py-0.5 text-title-small font-semibold text-on-secondary-container">
            <Icon name="smartToy" className="size-5" />
            By AI{item.model_label ? ` · ${item.model_label}` : ""}
          </span>
        ) : null}
      </span>
      {item.status === "arguing" ? (
        <p aria-live="polite" className="flex items-center gap-2 text-body-medium text-primary">
          <span className="size-2.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
          The AI is arguing for {item.author_name}…
        </p>
      ) : item.status === "failed" ? (
        <p className="text-body-medium text-error">The AI couldn&rsquo;t argue: {item.error}</p>
      ) : (
        <p className="text-body-large whitespace-pre-wrap">{item.text}</p>
      )}
      {item.sources.length ? (
        <div>
          <button
            type="button"
            className="rounded-extra-small px-1 text-label-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            onClick={() => onCites(item.sources)}
          >
            {`Cites (${String(item.sources.length)})`}
          </button>
        </div>
      ) : null}
      {item.has_audio ? <Recording token={token} argumentId={item.id} /> : null}
    </li>
  );
}

function ArgumentList({
  token,
  items,
  emptyText,
  onCites,
  freshIds,
}: {
  token: string;
  items: CourtArgument[];
  emptyText: string;
  onCites: (sources: CourtSource[]) => void;
  /** Arguments that just arrived: highlighted for a few seconds, and scrolled into view. */
  freshIds?: ReadonlySet<string>;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const freshCount = freshIds?.size ?? 0;
  useEffect(() => {
    const list = listRef.current;
    if (list && freshCount) list.scrollTop = list.scrollHeight;
  }, [freshCount]);
  return items.length ? (
    <ol
      ref={listRef}
      className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-medium border border-outline-variant p-3"
    >
      {items.map((item) => (
        <ArgumentItem
          key={item.id}
          token={token}
          item={item}
          onCites={onCites}
          isFresh={freshIds?.has(item.id) ?? false}
        />
      ))}
    </ol>
  ) : (
    <p className="text-body-medium text-on-surface-variant">{emptyText}</p>
  );
}

/** One of the advocate's two boxes: Human advocate or AI advocate. */
function ComposerPane({
  title,
  icon,
  help,
  children,
}: {
  title: string;
  icon: IconName;
  /** How the box works, shown on hovering (or focusing) the ? beside the title. */
  help: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 rounded-large border border-outline-variant bg-surface-container-low p-3"
    >
      <h4 className="flex items-center gap-2 text-title-small text-on-surface">
        <Icon name={icon} className="size-5 text-on-surface-variant" />
        {title}
        <span
          role="img"
          tabIndex={0}
          aria-label={`About ${title}: ${help}`}
          title={help}
          className="inline-flex cursor-help rounded-full text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="help" className="size-4.5" />
        </span>
      </h4>
      {children}
    </section>
  );
}

/** A small text button (Prompt, Passages) under the AI advocate's box. */
function ViewLink({
  icon,
  title,
  disabledReason,
  onClick,
  children,
}: {
  icon: IconName;
  title: string;
  disabledReason: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={disabledReason ?? title}
      aria-disabled={Boolean(disabledReason)}
      onClick={() => {
        if (!disabledReason) onClick();
      }}
      className={cn(
        "inline-flex min-h-9 items-center gap-1 rounded-extra-small px-1 text-label-large focus-visible:outline-2 focus-visible:outline-primary",
        disabledReason ? "cursor-not-allowed text-on-surface/38" : "text-primary hover:underline",
      )}
    >
      <Icon name={icon} className="size-4" />
      {children}
    </button>
  );
}

const FRESH_MS = 8_000; // how long a newly arrived argument stays highlighted

/** Arguments that arrived after the list first loaded (not on the first load), each kept for
 *  FRESH_MS; each arrival chimes. Only when `isWatching`. */
function useFreshArguments(isWatching: boolean, items: CourtArgument[]): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const ids = items.filter((item) => item.status !== "arguing").map((item) => item.id);
  const key = ids.join(",");
  useEffect(() => {
    if (!isWatching) return;
    if (seen.current === null) {
      seen.current = new Set(ids); // the first load: nothing is new
      return;
    }
    const arrived = ids.filter((id) => !seen.current?.has(id));
    if (!arrived.length) return;
    arrived.forEach((id) => seen.current?.add(id));
    playChime();
    setFresh((current) => new Set([...current, ...arrived]));
    const timer = window.setTimeout(() => {
      setFresh((current) => new Set([...current].filter((id) => !arrived.includes(id))));
    }, FRESH_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `ids`
  }, [isWatching, key]);
  return fresh;
}

/**
 * Arguments in the hearing. Advocates dictate (recorded) or type their arguments and save them,
 * or press AI for the AI to make their next submission at once. Judges don't argue: they see
 * the advocates' arguments live (new ones highlighted, with a chime) and write the Order (Human, or AI drafts it for them to edit) instead. When
 * the Lead Judge ends the hearing, everything is merged, in time order, into one record in the
 * case's Court Proceedings (arguments, the bench's questions and replies, then the order).
 */
export function ArgumentsBox({
  token,
  liveModelLabel = null,
  viewerSide = "petitioner",
}: {
  token: string;
  /** The Live Transcribe model in the master; null: only the browser's dictation is offered. */
  liveModelLabel?: string | null;
  /** Who is looking: a judge gets Order instead of making arguments. */
  viewerSide?: CourtArgument["author_side"];
}) {
  const queryClient = useQueryClient();
  const recorded = useQuery({
    queryKey: joinKeys.arguments(token),
    queryFn: ({ signal }) => joinApi.arguments(token, signal),
    // No polling: new arguments are pushed (useHearingEvents on the page).
  });
  const isBench = viewerSide === "bench";
  const [lastAiArgumentId, setLastAiArgumentId] = useState(() => readLastAiArgument(token));
  const [openView, setOpenView] = useState<"prompt" | "passages" | null>(null);
  const [cites, setCites] = useState<CourtSource[] | null>(null);
  const folders = useQuery({
    queryKey: joinKeys.folders(token),
    queryFn: ({ signal }) => joinApi.folders(token, signal),
    enabled: openView === "passages",
  });
  const folderLabels = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  const items = recorded.data?.items ?? [];
  const pleas = items.filter((item) => item.author_side !== "bench");
  const orders = items.filter((item) => item.author_side === "bench");
  const lastAiArgument = items.find((item) => item.id === lastAiArgumentId && item.is_ai);
  const viewReason = !lastAiArgument
    ? "Press AI first: this shows what the AI was given for your last AI argument"
    : lastAiArgument.status === "arguing"
      ? "The AI is still arguing…"
      : lastAiArgument.has_prompt
        ? null
        : "Not kept for this argument (made before this was added)";
  const endedAt = recorded.data?.ended_at ?? null;
  const freshIds = useFreshArguments(isBench && recorded.isSuccess, pleas);
  const chime = useChimeSetting();
  const setArguments = (data: CourtArguments) => queryClient.setQueryData(joinKeys.arguments(token), data);
  const [reviewAfter, setReviewAfter] = useState(0); // goes up after each argument you make yourself
  const save = (text: string, audio: Blob | null) =>
    joinApi.addArgument(token, { id: crypto.randomUUID(), text, audio }).then((data) => {
      setArguments(data);
      if (!isBench) setReviewAfter((count) => count + 1); // the AI reviews it (Points for the Human)
    });

  const endedNotice = endedAt ? (
    <Notice tone="info" title={`Hearing ended at ${localTime(endedAt)}`}>
      {recorded.data?.record_filename
        ? `Everything was merged, in time order, into Court Proceedings as “${recorded.data.record_filename}”.`
        : "Nothing was recorded."}
    </Notice>
  ) : null;

  return (
    <>
      {/* Judges don't argue: they follow the arguments here, live, and write the Order. */}
      {isBench ? (
        <section aria-label="Arguments" className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-title-small text-on-surface">Arguments</h3>
            <IconButton
              icon={chime.isOn ? "notificationsActive" : "notificationsOff"}
              label={chime.isOn ? "Chime is on: turn it off" : "Chime is off: turn it on"}
              aria-pressed={chime.isOn}
              onClick={chime.toggle}
            />
          </div>
          <ErrorNotice error={recorded.error} title="Couldn't load the arguments" />
          <ArgumentList
            onCites={setCites}
            token={token}
            items={pleas}
            freshIds={freshIds}
            emptyText="No arguments yet. They appear here as the advocates make them."
          />
          <p className="text-body-small text-on-surface-variant">
            New arguments appear here at once, highlighted, with a chime (and one when an advocate starts
            speaking). The bell turns the chime off in this browser.
          </p>
        </section>
      ) : null}
      {isBench ? null : (
        <section aria-label="Arguments" className="flex flex-col gap-2">
          <h3 className="text-title-small text-on-surface">Arguments</h3>
          <ErrorNotice error={recorded.error} title="Couldn't load the arguments" />
          <ArgumentList
            onCites={setCites}
            token={token}
            items={pleas}
            emptyText="No arguments yet: make the first one below."
          />
          {endedAt ? (
            endedNotice
          ) : (
            <HumanAiComposer
              token={token}
              liveModelLabel={liveModelLabel}
              textLabel="Your argument"
              draftStyle="bubble"
              hasLiveControls
              draftCaption="Type your argument, or press the microphone and speak…"
              rows={3}
              supportingText=""
              maxLength={ARGUMENT_MAX_CHARS}
              isRecorded
              onLiveText={(text) => void joinApi.speaking(token, text).catch(() => undefined)}
              submitLabel="Save argument"
              submitIcon="save"
              submitErrorTitle="Couldn't save the argument"
              onSubmit={save}
              ai={{
                modelLabel: "Argue with",
                hasThinking: true,
                pendingLabel: "The AI is arguing for you… (the others see its words as it writes)",
                title: "Press AI: it argues for you from the case documents.",
                errorTitle: "The AI couldn't argue",
                run: async (modelId, thinkingLevel) => {
                  const id = crypto.randomUUID();
                  const savedId = id.replaceAll("-", ""); // the server keeps the id without dashes
                  setLastAiArgumentId(savedId);
                  writeLastAiArgument(token, savedId);
                  setArguments(
                    await joinApi.argue(token, {
                      id,
                      model_id: modelId,
                      ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
                    }),
                  );
                  return null; // posted at once
                },
              }}
              layout={({ textBox, notices, aiBox, liveNote }) => (
                <div className="grid gap-3 expanded:grid-cols-2">
                  <ComposerPane
                    title="Human advocate"
                    icon="person"
                    help={`Type, or press the microphone and speak (its ▾ chooses how; your voice is recorded with the argument and the others see your words live); check it, then ↵ or Enter saves it.${liveNote}`}
                  >
                    <HumanPointsField
                      token={token}
                      reviewAfter={reviewAfter}
                      between={
                        <>
                          <ViewLink
                            icon="article"
                            disabledReason={viewReason}
                            title="The prompt your last AI argument was made with"
                            onClick={() => setOpenView("prompt")}
                          >
                            Prompt
                          </ViewLink>
                          <ViewLink
                            icon="manageSearch"
                            disabledReason={viewReason}
                            title="The passages the AI's search found for your last AI argument"
                            onClick={() => setOpenView("passages")}
                          >
                            Passages
                          </ViewLink>
                        </>
                      }
                    />
                    {textBox}
                    {notices}
                  </ComposerPane>
                  <ComposerPane
                    title="AI advocate"
                    icon="smartToy"
                    help="The AI makes your next submission from the case documents and the hearing so far, and adds it at once, marked By AI (charged to the Lead Judge). Its model and thinking are chosen in Retrieval settings."
                  >
                    <AiBriefField token={token} />
                    {aiBox}
                  </ComposerPane>
                  <p className="text-body-small text-on-surface-variant expanded:col-span-2">
                    When the Lead Judge ends the hearing, all arguments go into the court proceedings.
                  </p>
                </div>
              )}
            />
          )}
        </section>
      )}
      {isBench ? (
        <section aria-label="Order" className="flex flex-col gap-2">
          {endedAt ? endedNotice : null}
          {/* Collapsible: closed, it keeps what is being dictated or drafted. */}
          <ExpansionPanel
            icon="gavel"
            summary={
              <span className="flex flex-wrap items-baseline gap-x-2">
                Order
                <span className="text-body-small text-on-surface-variant">
                  {orders.length
                    ? `${String(orders.length)} part${orders.length === 1 ? "" : "s"} saved`
                    : "No order written yet"}
                </span>
              </span>
            }
          >
            <div className="flex flex-col gap-2">
              {orders.length ? (
                <ArgumentList onCites={setCites} token={token} items={orders} emptyText="" />
              ) : null}
              {endedAt ? null : (
                <HumanAiComposer
                  token={token}
                  liveModelLabel={liveModelLabel}
                  textLabel="The order"
                  rows={6}
                  supportingText="Human: dictate (your voice is recorded with it) or type the order; check it, then save. AI: the AI drafts today's order from the case documents, the arguments and the bench's questions and replies, into this box for you to edit before saving (charged to the Lead Judge). Saved parts go into the court proceedings as the ORDER when the hearing ends."
                  maxLength={ARGUMENT_MAX_CHARS}
                  isRecorded
                  submitLabel="Save order"
                  submitIcon="save"
                  submitErrorTitle="Couldn't save the order"
                  onSubmit={save}
                  ai={{
                    modelLabel: "Draft with",
                    pendingLabel: "Drafting…",
                    title: "The AI drafts today's order into the box, for you to edit before saving",
                    errorTitle: "The AI couldn't draft the order",
                    run: async (modelId) => (await joinApi.draftOrder(token, { model_id: modelId })).text,
                  }}
                />
              )}
            </div>
          </ExpansionPanel>
        </section>
      ) : null}
      <CitesDialog token={token} sources={cites} onClose={() => setCites(null)} />
      <PromptSourceDialog
        source={
          openView === "prompt" && lastAiArgument
            ? {
                queryKey: ["join", token, "arguments", lastAiArgument.id, "prompt"],
                load: (signal) => joinApi.argumentPrompt(token, lastAiArgument.id, signal),
                lastPartTitle: "Case details, retrieved passages and the arguments so far",
              }
            : null
        }
        onClose={() => setOpenView(null)}
      />
      <PassagesSourceDialog
        source={
          openView === "passages" && lastAiArgument
            ? {
                queryKey: ["join", token, "arguments", lastAiArgument.id, "passages"],
                load: (signal) => joinApi.argumentPassages(token, lastAiArgument.id, signal),
              }
            : null
        }
        getFolderLabel={(name) => folderLabels.get(name) ?? name}
        onClose={() => setOpenView(null)}
      />
    </>
  );
}
