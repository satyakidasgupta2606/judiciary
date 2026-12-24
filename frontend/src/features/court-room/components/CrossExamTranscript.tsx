import { useEffect, useRef } from "react";
import type { CourtArgument } from "@/features/join/api";
import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { formatTime } from "@/features/roster/dates";

const localTime = (iso: string) => formatTime(new Date(iso).toTimeString().slice(0, 5));

/** What is being said now, before it is saved: the examiner dictating, or the AI writing. */
export type CrossExamLive = { name: string; text: string; isAi: boolean } | null;

/**
 * A cross-examination as it goes: each question (left, from the advocate or their AI) and each
 * answer (right, from the witness), oldest first, then the question being put now.
 */
export function CrossExamTranscript({
  items,
  live,
  emptyText,
}: {
  items: CourtArgument[];
  live: CrossExamLive;
  emptyText: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const lastText = items.at(-1)?.text ?? "";
  useEffect(() => {
    const end = endRef.current;
    if (end && typeof end.scrollIntoView === "function") end.scrollIntoView({ block: "nearest" });
  }, [items.length, lastText, live?.text]);

  return (
    <div
      role="log"
      aria-label="Questions and answers"
      aria-live="polite"
      className="flex max-h-[50vh] min-h-40 flex-col gap-3 overflow-y-auto rounded-large bg-surface-container-lowest p-3"
    >
      {items.length === 0 && !live ? (
        <p className="m-auto text-body-medium text-on-surface-variant">{emptyText}</p>
      ) : null}
      {items.map((item) => {
        const isAnswer = item.kind === "cross_answer";
        return (
          <div
            key={item.id}
            className={cn("flex max-w-[85%] flex-col gap-1", isAnswer && "items-end self-end")}
          >
            <span className="flex items-center gap-1 text-label-medium text-on-surface-variant">
              <span className="font-semibold">{isAnswer ? "A." : "Q."}</span>
              {item.author_name} · {localTime(item.created_at)}
              {item.is_ai ? (
                <span className="inline-flex items-center gap-1 rounded-small bg-secondary-container px-1.5 text-on-secondary-container">
                  <Icon name="smartToy" className="size-4" />
                  By AI
                </span>
              ) : null}
            </span>
            <p
              className={cn(
                "rounded-large px-3 py-2 text-body-large whitespace-pre-wrap",
                isAnswer
                  ? "rounded-tr-extra-small bg-primary-container text-on-primary-container"
                  : "rounded-tl-extra-small bg-surface-container-high text-on-surface",
                item.status === "failed" && "text-error",
              )}
            >
              {item.status === "arguing"
                ? `The AI is framing ${item.author_name}'s question…`
                : item.status === "failed"
                  ? `The AI couldn't ask: ${item.error ?? ""}`
                  : item.text}
            </p>
          </div>
        );
      })}
      {live ? (
        <div className="flex max-w-[85%] flex-col gap-1" aria-label={`${live.name} is asking`}>
          <span className="flex items-center gap-2 text-label-medium text-primary">
            <span className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
            {live.isAi ? `The AI is asking for ${live.name}…` : `${live.name} is asking…`}
          </span>
          <p className="rounded-large rounded-tl-extra-small border border-dashed border-primary px-3 py-2 text-body-large whitespace-pre-wrap">
            {live.text}
          </p>
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}
