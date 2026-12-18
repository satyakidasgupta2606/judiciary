import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { joinApi, joinKeys, type CourtMessage } from "@/features/join/api";
import { formatTime } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { CircularProgress } from "@/shared/components/CircularProgress";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Markdown } from "@/shared/components/Markdown";
import { TextArea } from "@/shared/components/TextArea";
import { describeRetrieval } from "@/features/assistant/retrieval";
import { cn } from "@/shared/lib/cn";

const QUESTION_MAX_CHARS = 4000;

const SIDE_LABEL: Record<CourtMessage["author_side"], string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
};

const localTime = (iso: string) => formatTime(new Date(iso).toTimeString().slice(0, 5));

function Turn({ message }: { message: CourtMessage }) {
  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-col gap-1 self-end rounded-large rounded-br-extra-small bg-secondary-container px-4 py-2 text-on-secondary-container medium:max-w-[80%]">
        <span className="text-label-medium">
          {message.author_name} · {SIDE_LABEL[message.author_side]} · {localTime(message.created_at)}
        </span>
        <p className="text-body-large whitespace-pre-wrap">{message.question}</p>
      </div>
      <div
        className={cn(
          "flex flex-col gap-1 rounded-large rounded-bl-extra-small px-4 py-2 medium:max-w-[90%]",
          message.status === "failed" ? "bg-error-container text-on-error-container" : "bg-surface-container",
        )}
      >
        <span className="text-label-medium text-on-surface-variant">
          AI{message.model_label ? ` · ${message.model_label}` : ""}
        </span>
        {message.status === "answering" ? (
          <span className="flex items-center gap-2 text-body-medium text-on-surface-variant">
            <CircularProgress className="size-4 text-primary" /> Reading the case documents and answering…
          </span>
        ) : message.status === "failed" ? (
          <p className="text-body-medium">{message.error || "The AI couldn't answer."}</p>
        ) : (
          <>
            <Markdown>{message.answer}</Markdown>
            {message.warnings.map((warning) => (
              <p key={warning} className="text-body-small text-warning">
                {warning}
              </p>
            ))}
            {message.sources.length ? (
              <p className="text-body-small text-on-surface-variant">
                Sources:{" "}
                {message.sources.map((source) => `[${source.citation_number}] ${source.filename}`).join("; ")}
              </p>
            ) : null}
            {message.retrieval ? (
              <p className="text-body-small text-on-surface-variant">
                {describeRetrieval(message.retrieval)}
              </p>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}

/**
 * The hearing's shared conversation: everyone on the hearing sees it and can ask; the AI
 * answers each message from the case's documents, remembering every earlier turn.
 */
export function HearingConversation({ token, isEnded = false }: { token: string; isEnded?: boolean }) {
  const queryClient = useQueryClient();
  const messages = useQuery({
    queryKey: joinKeys.messages(token),
    queryFn: ({ signal }) => joinApi.messages(token, signal),
    // No polling: questions and answers are pushed to everyone (useHearingEvents on the page).
  });
  const ask = useMutation({
    mutationFn: (question: string) => joinApi.ask(token, { id: crypto.randomUUID(), question }),
    // The answer comes back here too (and by push): put it in place without reloading them all.
    onSuccess: (message) =>
      queryClient.setQueryData<CourtMessage[]>(joinKeys.messages(token), (messages) =>
        messages ? [...messages.filter((existing) => existing.id !== message.id), message] : messages,
      ),
  });
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const count = messages.data?.length ?? 0;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight; // keep the newest turn in view
  }, [count]);

  function send(event?: SyntheticEvent) {
    event?.preventDefault();
    const question = draft.trim();
    if (!question || ask.isPending) return;
    ask.mutate(question, { onSuccess: () => setDraft("") });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) send(event);
  }

  return (
    <section aria-label="Conversation" className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">Conversation</h3>
      <ErrorNotice error={messages.error} title="Couldn't load the conversation" />
      {!count && isEnded ? null : count ? (
        <ol
          ref={listRef}
          className="flex max-h-[28rem] flex-col gap-4 overflow-y-auto rounded-medium border border-outline-variant p-3"
        >
          {messages.data?.map((message) => (
            <Turn key={message.id} message={message} />
          ))}
        </ol>
      ) : (
        <p className="text-body-medium text-on-surface-variant">
          Nothing asked yet. The bench and the advocates see this conversation; the AI answers each message
          from the case's documents and remembers the whole hearing.
        </p>
      )}
      {isEnded ? (
        <p className="text-body-medium text-on-surface-variant">
          {count
            ? "The hearing has ended; the conversation is closed."
            : "The hearing has ended; nothing was asked."}
        </p>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={send}>
          <TextArea
            label="Ask about the case"
            rows={3}
            maxLength={QUESTION_MAX_CHARS}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            supportingText="Everyone on the hearing sees your message and the answer. Ctrl+Enter sends."
          />
          <ErrorNotice error={ask.error} title="Couldn't send" />
          <div className="flex justify-end">
            <Button
              type="submit"
              icon="send"
              isLoading={ask.isPending}
              disabledReason={draft.trim() ? null : "Type a message first"}
            >
              Send
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
