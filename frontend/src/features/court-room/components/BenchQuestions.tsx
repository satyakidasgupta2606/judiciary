import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { joinApi, joinKeys, type BenchItem, type BenchThread } from "@/features/join/api";
import { formatTime } from "@/features/roster/dates";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SelectField } from "@/shared/components/SelectField";
import { Icon } from "@/shared/components/Icon";
import { describeTimeLeft, useCountdown } from "../countdown";
import { PassagesSourceDialog } from "@/features/assistant/components/PassagesDialog";
import { PromptSourceDialog } from "@/features/assistant/components/PromptDialog";
import { Button } from "@/shared/components/Button";
import { useAiModel } from "../useAiModel";
import { CitesDialog } from "./CitesDialog";
import { HumanAiComposer } from "./HumanAiComposer";

const TEXT_MAX_CHARS = 10_000; // config.BENCH_TEXT_MAX_CHARS
const SIDE_LABEL: Record<BenchItem["author_side"], string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
};

const localTime = (iso: string) => formatTime(new Date(iso).toTimeString().slice(0, 5));

export type Viewer = { name: string; side: BenchItem["author_side"] };

/** "Mr. A is replying · 4:59 left", while their turn lasts. */
function TurnLine({ item, viewer }: { item: BenchItem; viewer: Viewer }) {
  const secondsLeft = useCountdown(item.replying?.ends_at);
  if (!item.replying || secondsLeft === null || secondsLeft <= 0) return null;
  const who = item.replying.name === viewer.name ? "You are" : `${item.replying.name} is`;
  return (
    <p aria-live="polite" className="flex items-center gap-2 text-body-small text-primary">
      <span className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
      {who} replying · {describeTimeLeft(secondsLeft)}
    </p>
  );
}

function Byline({ item }: { item: BenchItem }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-label-medium text-on-surface-variant">
      {localTime(item.created_at)} · {item.author_name} · {SIDE_LABEL[item.author_side]}
      {item.kind === "question" ? <span>· to {item.to_name ?? "all counsel"}</span> : null}
      {item.is_ai ? (
        <span className="inline-flex items-center gap-1 rounded-small bg-secondary-container px-1.5 py-0.5 text-on-secondary-container">
          <Icon name="smartToy" className="size-4" />
          {item.kind === "reply" ? "By AI" : "AI judge"}
          {item.model_label ? ` · ${item.model_label}` : ""}
        </span>
      ) : null}
    </span>
  );
}

type View = "prompt" | "passages" | "cites";
type OnView = (view: View, item: BenchItem) => void;

/** A small text-style button that opens a dialog (Prompt, Passages, Cites). */
function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="rounded-extra-small px-1 text-label-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ItemText({ item, onView }: { item: BenchItem; onView: OnView }) {
  if (item.status === "writing") {
    return (
      <p aria-live="polite" className="flex items-center gap-2 text-body-medium text-primary">
        <span className="size-2.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
        {item.kind === "reply"
          ? `The AI is answering for ${item.author_name}…`
          : "The AI judge is framing a question…"}
      </p>
    );
  }
  if (item.status === "failed") {
    return (
      <p className="text-body-medium text-error">
        {item.kind === "reply" ? "The AI couldn’t answer: " : "The AI judge couldn’t ask: "}
        {item.error}
      </p>
    );
  }
  return (
    <>
      <p className="text-body-large whitespace-pre-wrap">{item.text}</p>
      {item.has_prompt || item.sources.length ? (
        <div className="flex flex-wrap gap-x-1">
          {item.has_prompt ? (
            <>
              <LinkButton onClick={() => onView("prompt", item)}>Prompt</LinkButton>
              <LinkButton onClick={() => onView("passages", item)}>Passages</LinkButton>
            </>
          ) : null}
          {item.sources.length ? (
            <LinkButton
              onClick={() => onView("cites", item)}
            >{`Sources (${String(item.sources.length)})`}</LinkButton>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Why `viewer` can't press Reply on `question` now; null: they can. */
function getReplyBlock(question: BenchItem, viewer: Viewer, now: number): string | null {
  if (viewer.side === "bench") return "Only advocates reply to the bench";
  if (question.status !== "made") return "Wait for the question";
  if (question.to_name && question.to_name !== viewer.name) return `This question is for ${question.to_name}`;
  const turn = question.replying;
  if (turn && new Date(turn.ends_at).getTime() > now && turn.name !== viewer.name) {
    return `${turn.name} is replying; wait until they finish`;
  }
  return null;
}

/** One window: the questions in it, each with its replies, and Reply for advocates. */
function BenchPane({
  title,
  emptyText,
  questions,
  repliesTo,
  viewer,
  isEnded,
  answerWith,
  replyBox,
  onReply,
  isTaking,
  onAiReply,
  answeringId,
  aiModel,
  footer,
  onView,
}: {
  title: string;
  emptyText: string;
  questions: BenchItem[];
  repliesTo: (questionId: string) => BenchItem[];
  viewer: Viewer;
  isEnded: boolean;
  /** How advocates answer here: "reply" takes the turn to write or dictate (Human judges);
   *  "ai" has the AI answer at once (AI judge). */
  answerWith: "reply" | "ai";
  /** While it's the viewer's turn: the reply box, opened under that question. */
  replyBox?: { questionId: string; node: ReactNode } | undefined;
  onReply: (questionId: string) => void;
  isTaking: boolean;
  /** AI answers the question for the viewer (an advocate). */
  onAiReply: (questionId: string) => void;
  /** The question the viewer's AI is answering now; null: none. */
  answeringId: string | null;
  aiModel: ReturnType<typeof useAiModel>;
  /** Shown at the bottom of the window (the judge's draft question, in Human judges). */
  footer?: ReactNode;
  onView: OnView;
}) {
  const now = Date.now();
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 rounded-medium border border-outline-variant p-3"
    >
      <h4 className="flex items-center gap-2 text-title-small">
        <Icon name={title === "AI judge" ? "smartToy" : "gavel"} className="size-5" />
        {title}
      </h4>
      {questions.length ? (
        <ol className="flex max-h-96 flex-col gap-4 overflow-y-auto">
          {questions.map((question) => {
            const block = getReplyBlock(question, viewer, now);
            const isMine =
              question.replying?.name === viewer.name && new Date(question.replying.ends_at).getTime() > now;
            return (
              <li key={question.id} className="flex flex-col gap-2">
                {/* Each question or comment in its own box… */}
                <div className="flex flex-col gap-1 rounded-large bg-surface-container-highest p-3">
                  <Byline item={question} />
                  <ItemText item={question} onView={onView} />
                </div>
                {/* …and each reply in its own, indented under it. */}
                {repliesTo(question.id).length ? (
                  <ol aria-label="Replies" className="ml-6 flex flex-col gap-2">
                    {repliesTo(question.id).map((reply) => (
                      <li
                        key={reply.id}
                        className="flex flex-col gap-0.5 rounded-large bg-secondary-container p-3 text-on-secondary-container"
                      >
                        <Byline item={reply} />
                        <ItemText item={reply} onView={onView} />
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div className="ml-6 flex flex-col gap-1">
                  <TurnLine item={question} viewer={viewer} />
                  {replyBox?.questionId === question.id ? (
                    replyBox.node
                  ) : viewer.side !== "bench" && !isEnded && !isMine && question.status === "made" ? (
                    answerWith === "reply" ? (
                      <div>
                        <Button
                          variant="text"
                          icon="reply"
                          disabledReason={block}
                          isLoading={isTaking}
                          onClick={() => onReply(question.id)}
                        >
                          Reply
                        </Button>
                      </div>
                    ) : (
                      // The AI answers for you at once: Ask with ▾ chooses the model.
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <button
                          type="button"
                          aria-label={`AI: answer ${question.author_name}`}
                          title={
                            block ??
                            `The AI answers this for you at once, from the case documents, with ${aiModel.modelLabel} (Retrieval settings)`
                          }
                          disabled={Boolean(block) || answeringId !== null || !aiModel.modelId}
                          className="ml-1 flex h-9 items-center gap-1 rounded-medium bg-primary px-3 text-label-large text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38"
                          onClick={() => onAiReply(question.id)}
                        >
                          <Icon name="smartToy" className="size-5" />
                          {answeringId === question.id ? "Answering…" : "AI"}
                        </button>
                      </div>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-body-medium text-on-surface-variant">{emptyText}</p>
      )}
      {footer}
    </section>
  );
}

/**
 * "Ask about the case": the bench's questions and comments in two windows, Human judges (a
 * judge's own words) and AI judge (put by the AI when a judge presses AI), for all counsel.
 * Judges dictate (or type) into the draft at the bottom of Human judges, with Human (and Ask)
 * under it; AI under the AI judge window. Advocates reply one at a time: the first to press Reply holds the
 * turn; the others see who is replying and wait. Everything is pushed to everyone.
 */
export function BenchQuestions({
  token,
  viewer,
  advocates,
  calledOn = null,
  liveModelLabel = null,
  isEnded,
}: {
  token: string;
  viewer: Viewer;
  /** Every advocate in the case, for To. */
  advocates: string[];
  /** The advocate the Lead Judge has called on: To starts on them. */
  calledOn?: string | null;
  liveModelLabel?: string | null;
  isEnded: boolean;
}) {
  const queryClient = useQueryClient();
  const thread = useQuery({
    queryKey: joinKeys.bench(token),
    queryFn: ({ signal }) => joinApi.bench(token, signal),
    // No polling: questions, replies and turns are pushed (useHearingEvents on the page).
  });
  const setThread = (data: BenchThread) => queryClient.setQueryData(joinKeys.bench(token), data);
  const take = useMutation({
    mutationFn: (questionId: string) => joinApi.takeTurn(token, questionId),
    onSuccess: setThread,
  });
  const giveUp = useMutation({
    mutationFn: (questionId: string) => joinApi.giveUpTurn(token, questionId),
    onSuccess: setThread,
  });
  const aiModel = useAiModel();
  const answer = useMutation({
    mutationFn: (questionId: string) =>
      joinApi.replyAi(token, questionId, {
        id: crypto.randomUUID(),
        model_id: aiModel.modelId,
        ...(aiModel.thinking.level ? { thinking_level: aiModel.thinking.level } : {}),
      }),
    onSuccess: setThread,
  });
  const answeringId = answer.isPending ? answer.variables : null;
  const items = thread.data?.items ?? [];
  const questions = items.filter((item) => item.kind === "question");
  const now = Date.now();
  const myTurn = questions.find(
    (question) =>
      question.replying?.name === viewer.name && new Date(question.replying.ends_at).getTime() > now,
  );
  const repliesTo = (questionId: string) =>
    items.filter((item) => item.kind === "reply" && item.question_id === questionId);
  const isBench = viewer.side === "bench";
  // Who a judge's question is for: null follows the Lead Judge's call-on (All counsel if none).
  const [humanTo, setHumanTo] = useState<string | null>(null);
  const [aiTo, setAiTo] = useState<string | null>(null);
  // A new call-on wins over a choice made by hand: both To follow it again.
  const [lastCalledOn, setLastCalledOn] = useState(calledOn);
  if (calledOn !== lastCalledOn) {
    setLastCalledOn(calledOn);
    setHumanTo(null);
    setAiTo(null);
  }
  const followingCallOn = calledOn && advocates.includes(calledOn) ? calledOn : "";
  const humanToName = humanTo ?? followingCallOn;
  const aiToName = aiTo ?? followingCallOn;
  const toChooser = (value: string, onChange: (name: string) => void) => (
    <div className="w-56">
      <SelectField label="To" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All counsel</option>
        {advocates.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </SelectField>
    </div>
  );
  const [viewing, setViewing] = useState<{ view: View; item: BenchItem } | null>(null);
  const viewedId = viewing?.item.id ?? "";
  const folders = useQuery({
    queryKey: joinKeys.folders(token),
    queryFn: ({ signal }) => joinApi.folders(token, signal),
    enabled: viewing?.view === "passages",
  });
  const folderLabels = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  // Reply opens a message box under the question: type, or dictate with the mic ▾; ↵ (or Enter) sends.
  const replyBox =
    !isEnded && !isBench && myTurn
      ? {
          questionId: myTurn.id,
          node: (
            <div className="flex flex-col gap-1">
              <ErrorNotice error={giveUp.error} title="Couldn't give up the turn" />
              <HumanAiComposer
                key={myTurn.id}
                token={token}
                liveModelLabel={liveModelLabel}
                textLabel="Your reply"
                draftStyle="bubble"
                draftCaption="Type your reply, or press the mic and speak"
                rows={2}
                supportingText="Type or dictate your reply, then send. Others wait until you send or give up the turn."
                maxLength={TEXT_MAX_CHARS}
                submitLabel="Send reply"
                submitErrorTitle="Couldn't send the reply"
                onSubmit={(text) =>
                  joinApi.reply(token, myTurn.id, { id: crypto.randomUUID(), text }).then(setThread)
                }
                onLiveText={(text) => void joinApi.speaking(token, text).catch(() => undefined)}
                layout={({ textBox, notices }) => (
                  <>
                    {textBox}
                    {notices}
                    <div>
                      <Button
                        type="button"
                        variant="text"
                        icon="close"
                        isLoading={giveUp.isPending}
                        onClick={() => giveUp.mutate(myTurn.id)}
                      >
                        Give up turn
                      </Button>
                    </div>
                  </>
                )}
              />
            </div>
          ),
        }
      : undefined;
  const renderHumanPane = (footer?: ReactNode) => (
    <BenchPane
      footer={footer}
      title="Human judges"
      emptyText="No questions from the judges yet."
      answerWith="reply"
      replyBox={replyBox}
      questions={questions.filter((question) => question.pane === "human")}
      repliesTo={repliesTo}
      viewer={viewer}
      isEnded={isEnded}
      onReply={(questionId) => take.mutate(questionId)}
      isTaking={take.isPending}
      onAiReply={(questionId) => answer.mutate(questionId)}
      answeringId={answeringId}
      aiModel={aiModel}
      onView={(view, item) => setViewing({ view, item })}
    />
  );
  const renderAiPane = (footer?: ReactNode) => (
    <BenchPane
      footer={footer}
      title="AI judge"
      emptyText="No questions from the AI judge yet."
      answerWith="ai"
      questions={questions.filter((question) => question.pane === "ai")}
      repliesTo={repliesTo}
      viewer={viewer}
      isEnded={isEnded}
      onReply={(questionId) => take.mutate(questionId)}
      isTaking={take.isPending}
      onAiReply={(questionId) => answer.mutate(questionId)}
      answeringId={answeringId}
      aiModel={aiModel}
      onView={(view, item) => setViewing({ view, item })}
    />
  );

  return (
    <section aria-label="Ask about the case" className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">Ask about the case</h3>
      <p className="text-body-small text-on-surface-variant">
        The bench asks questions or makes comments, to all counsel or one advocate (To starts on the one the
        Lead Judge called on): in its own words (Human judges) or through the AI judge. Advocates reply one at
        a time: press Reply to take the turn.
      </p>
      <ErrorNotice error={thread.error} title="Couldn't load the questions" />
      <ErrorNotice error={take.error} title="Couldn't take the turn" />
      <ErrorNotice error={answer.error} title="The AI couldn't answer" />
      {isBench && !isEnded ? (
        <HumanAiComposer
          token={token}
          liveModelLabel={liveModelLabel}
          textLabel="Your question or comment"
          draftStyle="bubble"
          hasLiveControls
          draftCaption="Ask a question or make a comment…"
          rows={2}
          supportingText=""
          maxLength={TEXT_MAX_CHARS}
          submitLabel="Ask"
          submitErrorTitle="Couldn't ask"
          onSubmit={(text) =>
            joinApi
              .askBench(token, { id: crypto.randomUUID(), text, to_name: humanToName || null })
              .then((data) => {
                setThread(data);
                setHumanTo(null); // the next question follows the call-on again
              })
          }
          ai={{
            modelLabel: "Ask with",
            hasThinking: true,
            pendingLabel: "The AI judge is writing…",
            title: "Press AI: the AI judge puts the bench's next question, here.",
            errorTitle: "The AI judge couldn't ask",
            run: async (modelId, thinkingLevel) => {
              setThread(
                await joinApi.askAiJudge(token, {
                  id: crypto.randomUUID(),
                  model_id: modelId,
                  to_name: aiToName || null,
                  ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
                }),
              );
              setAiTo(null); // the next question follows the call-on again
              return null; // posted at once
            },
          }}
          beforeSubmit={toChooser(humanToName, setHumanTo)}
          aiExtra={toChooser(aiToName, setAiTo)}
          layout={({ textBox, notices, humanRow, aiRow, aiBox, liveNote }) => (
            <>
              <div className="grid gap-3 expanded:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-2">
                  {renderHumanPane(
                    <div className="flex flex-col gap-2">
                      {textBox}
                      {notices}
                    </div>,
                  )}
                  {humanRow}
                  <p className="text-body-small text-on-surface-variant">
                    Type in the box, or press the microphone and speak (its ▾ chooses how); check it, then ↵
                    or Enter.
                    {liveNote}
                  </p>
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  {renderAiPane(aiBox)}
                  {aiRow}
                  <p className="text-body-small text-on-surface-variant">
                    AI: the AI judge puts a question at once, from the case documents and the hearing so far
                    (charged to the Lead Judge); Ask with ▾ chooses the model.
                  </p>
                </div>
              </div>
            </>
          )}
        />
      ) : (
        <div className="grid gap-3 expanded:grid-cols-2">
          {renderHumanPane()}
          {renderAiPane()}
        </div>
      )}
      <PromptSourceDialog
        source={
          viewing?.view === "prompt"
            ? {
                queryKey: ["join", token, "bench", viewedId, "prompt"],
                load: (signal) => joinApi.benchPrompt(token, viewedId, signal),
                lastPartTitle: "Case details, retrieved passages and the hearing so far",
              }
            : null
        }
        onClose={() => setViewing(null)}
      />
      <PassagesSourceDialog
        source={
          viewing?.view === "passages"
            ? {
                queryKey: ["join", token, "bench", viewedId, "passages"],
                load: (signal) => joinApi.benchPassages(token, viewedId, signal),
              }
            : null
        }
        getFolderLabel={(name) => folderLabels.get(name) ?? name}
        onClose={() => setViewing(null)}
      />
      <CitesDialog
        title="Documents the AI judge was given"
        token={token}
        sources={viewing?.view === "cites" ? viewing.item.sources : null}
        onClose={() => setViewing(null)}
      />
    </section>
  );
}
