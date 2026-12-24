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
import { Dialog } from "@/shared/components/Dialog";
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
import { ComposerPane } from "./ComposerPane";
import { HumanAiComposer } from "./HumanAiComposer";

const ARGUMENT_MAX_CHARS = 20_000;
const SIDE_LABEL: Record<CourtArgument["author_side"], string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
  witness: "Witness",
};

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
  onMaterial,
  isFresh = false,
}: {
  token: string;
  item: CourtArgument;
  onCites: (sources: CourtSource[]) => void;
  /** Its Prompt and Passages (AI arguments you may see them for); absent: not offered. */
  onMaterial?: ((argumentId: string, kind: "prompt" | "passages") => void) | undefined;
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
      {item.sources.length || (onMaterial && item.is_ai && item.has_prompt && item.status === "made") ? (
        <div className="flex flex-wrap items-center gap-x-2">
          {item.sources.length ? (
            <button
              type="button"
              className="rounded-extra-small px-1 text-label-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
              onClick={() => onCites(item.sources)}
            >
              {`Cites (${String(item.sources.length)})`}
            </button>
          ) : null}
          {onMaterial && item.is_ai && item.has_prompt && item.status === "made" ? (
            <>
              <ViewLink
                icon="article"
                disabledReason={null}
                title="The prompt this AI argument was made with"
                onClick={() => onMaterial(item.id, "prompt")}
              >
                Prompt
              </ViewLink>
              <ViewLink
                icon="manageSearch"
                disabledReason={null}
                title="The passages the AI's search found for this argument"
                onClick={() => onMaterial(item.id, "passages")}
              >
                Passages
              </ViewLink>
            </>
          ) : null}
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
  onMaterial,
  freshIds,
}: {
  token: string;
  items: CourtArgument[];
  emptyText: string;
  onCites: (sources: CourtSource[]) => void;
  /** Which AI arguments offer Prompt and Passages, and opening them. */
  onMaterial?: (
    item: CourtArgument,
  ) => ((argumentId: string, kind: "prompt" | "passages") => void) | undefined;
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
          onMaterial={onMaterial?.(item)}
          isFresh={freshIds?.has(item.id) ?? false}
        />
      ))}
    </ol>
  ) : (
    <p className="text-body-medium text-on-surface-variant">{emptyText}</p>
  );
}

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
  isOrderOpen = false,
  onOrderClose = () => undefined,
  viewerName = "",
  isLead = false,
}: {
  token: string;
  /** The Live Transcribe model in the master; null: only the browser's dictation is offered. */
  liveModelLabel?: string | null;
  /** Who is looking: a judge gets Order instead of making arguments. */
  viewerSide?: CourtArgument["author_side"];
  /** Judges: the Order pop-up (opened by the Order button in the hearing's header). */
  isOrderOpen?: boolean;
  onOrderClose?: () => void;
  /** Your name in the hearing: your own AI arguments show their Prompt and Passages. */
  viewerName?: string;
  /** The Lead Judge sees every AI argument's Prompt and Passages. */
  isLead?: boolean;
}) {
  const queryClient = useQueryClient();
  const recorded = useQuery({
    queryKey: joinKeys.arguments(token),
    queryFn: ({ signal }) => joinApi.arguments(token, signal),
    // No polling: new arguments are pushed (useHearingEvents on the page).
  });
  const isBench = viewerSide === "bench";
  const [openView, setOpenView] = useState<"prompt" | "passages" | "reviewPrompt" | "reviewPassages" | null>(
    null,
  );
  // Prompt and Passages beside Points for the Human: the AI's last review of those points.
  const humanPoints = useQuery({
    queryKey: joinKeys.humanPoints(token),
    queryFn: ({ signal }) => joinApi.humanPoints(token, signal),
    enabled: viewerSide !== "bench",
  });
  const reviewedAt = humanPoints.data?.reviewed_at ?? "";
  const reviewReason = humanPoints.data?.has_review_prompt
    ? null
    : "Press Review with AI first: this shows what the AI was given for its last review of your points";
  const [cites, setCites] = useState<CourtSource[] | null>(null);
  const folders = useQuery({
    queryKey: joinKeys.folders(token),
    queryFn: ({ signal }) => joinApi.folders(token, signal),
    enabled: openView === "passages" || openView === "reviewPassages",
  });
  const folderLabels = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  const items = recorded.data?.items ?? [];
  // A cross-examination's questions and answers are shown in its own pop-up (Cross Exam).
  const pleas = items.filter((item) => !item.exam_id && item.author_side !== "bench");
  const orders = items.filter((item) => !item.exam_id && item.author_side === "bench");
  // An AI argument's Prompt or Passages, opened from the list.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const viewed = items.find((item) => item.id === chosenId && item.is_ai);
  const openMaterial = (argumentId: string, kind: "prompt" | "passages") => {
    setChosenId(argumentId);
    setOpenView(kind);
  };
  const materialFor = (item: CourtArgument) =>
    isLead || (viewerName !== "" && item.author_name === viewerName) ? openMaterial : undefined;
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
            onMaterial={materialFor}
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
            onMaterial={materialFor}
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
                            disabledReason={reviewReason}
                            title="The prompt the AI's last review of your points was made with"
                            onClick={() => setOpenView("reviewPrompt")}
                          >
                            Prompt
                          </ViewLink>
                          <ViewLink
                            icon="manageSearch"
                            disabledReason={reviewReason}
                            title="The passages the AI's search found for its last review of your points"
                            onClick={() => setOpenView("reviewPassages")}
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
      {isBench && endedAt ? endedNotice : null}
      {isBench ? (
        /* A pop-up (the Order button beside Link): closed, it keeps what is being dictated or drafted. */
        <Dialog
          isOpen={isOrderOpen}
          onClose={onOrderClose}
          title="Order"
          subtitle={
            orders.length
              ? `${String(orders.length)} part${orders.length === 1 ? "" : "s"} saved`
              : "No order written yet"
          }
          variant="wide"
          actions={
            <Button variant="text" onClick={onOrderClose}>
              Close
            </Button>
          }
        >
          <section aria-label="Order" className="flex flex-col gap-2">
            {orders.length ? (
              <ArgumentList onCites={setCites} token={token} items={orders} emptyText="" />
            ) : null}
            {endedAt ? null : (
              <HumanAiComposer
                token={token}
                liveModelLabel={liveModelLabel}
                textLabel="The order"
                draftStyle="bubble"
                draftCaption="Type the order, or press the microphone and speak…"
                rows={6}
                supportingText=""
                maxLength={ARGUMENT_MAX_CHARS}
                isRecorded
                submitLabel="Save order"
                submitIcon="save"
                submitErrorTitle="Couldn't save the order"
                onSubmit={save}
                ai={{
                  modelLabel: "Draft with",
                  pendingLabel: "Drafting…",
                  title:
                    "The AI drafts today's order into the Human judge box, for you to edit before saving",
                  errorTitle: "The AI couldn't draft the order",
                  run: async (modelId) => (await joinApi.draftOrder(token, { model_id: modelId })).text,
                }}
                layout={({ textBox, notices, aiBox, liveNote }) => (
                  <div className="grid gap-3 expanded:grid-cols-2">
                    <ComposerPane
                      title="Human judge"
                      icon="gavel"
                      help={`Type the order, or press the microphone and speak (its ▾ chooses how; your voice is recorded with it); check it, then ↵ or Enter saves it.${liveNote}`}
                    >
                      {textBox}
                      {notices}
                    </ComposerPane>
                    <ComposerPane
                      title="AI judge"
                      icon="smartToy"
                      help="The AI drafts today's order from the case documents, the arguments and the bench's questions and replies, into the Human judge box for you to edit before saving (charged to the Lead Judge). Its model and thinking are chosen in Settings."
                    >
                      {aiBox}
                    </ComposerPane>
                    <p className="text-body-small text-on-surface-variant expanded:col-span-2">
                      Saved parts go into the court proceedings as the ORDER when the hearing ends.
                    </p>
                  </div>
                )}
              />
            )}
          </section>
        </Dialog>
      ) : null}
      <CitesDialog token={token} sources={cites} onClose={() => setCites(null)} />
      <PromptSourceDialog
        source={
          openView === "reviewPrompt"
            ? {
                queryKey: ["join", token, "human-points", "review", reviewedAt, "prompt"],
                load: (signal) => joinApi.humanPointsReviewPrompt(token, signal),
                lastPartTitle: "Case details, retrieved passages, the hearing so far and your notes",
              }
            : null
        }
        onClose={() => setOpenView(null)}
      />
      <PassagesSourceDialog
        source={
          openView === "reviewPassages"
            ? {
                queryKey: ["join", token, "human-points", "review", reviewedAt, "passages"],
                load: (signal) => joinApi.humanPointsReviewPassages(token, signal),
              }
            : null
        }
        getFolderLabel={(name) => folderLabels.get(name) ?? name}
        onClose={() => setOpenView(null)}
      />
      <PromptSourceDialog
        source={
          openView === "prompt" && viewed
            ? {
                queryKey: ["join", token, "arguments", viewed.id, "prompt"],
                load: (signal) => joinApi.argumentPrompt(token, viewed.id, signal),
                lastPartTitle: "Case details, retrieved passages and the arguments so far",
              }
            : null
        }
        onClose={() => setOpenView(null)}
      />
      <PassagesSourceDialog
        source={
          openView === "passages" && viewed
            ? {
                queryKey: ["join", token, "arguments", viewed.id, "passages"],
                load: (signal) => joinApi.argumentPassages(token, viewed.id, signal),
              }
            : null
        }
        getFolderLabel={(name) => folderLabels.get(name) ?? name}
        onClose={() => setOpenView(null)}
      />
    </>
  );
}
