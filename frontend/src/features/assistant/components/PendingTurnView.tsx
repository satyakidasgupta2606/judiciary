import { Button } from "@/shared/components/Button";
import { CircularProgress } from "@/shared/components/CircularProgress";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Markdown } from "@/shared/components/Markdown";
import { Notice } from "@/shared/components/Notice";
import type { PendingTurn } from "../types";
import { QuestionBubble } from "./QuestionBubble";
import { SourcesList } from "./SourcesList";

type PendingTurnViewProps = {
  turn: PendingTurn;
  modelLabel: string;
  isStreaming: boolean;
  onDismiss: () => void;
};

/** The answer being streamed (or the error that stopped it). */
export function PendingTurnView({ turn, modelLabel, isStreaming, onDismiss }: PendingTurnViewProps) {
  return (
    <article className="flex flex-col gap-3" aria-live="polite" aria-busy={isStreaming}>
      <QuestionBubble text={turn.question} />
      <div className="flex flex-col gap-3 rounded-large rounded-tl-extra-small bg-surface-container px-4 py-3">
        {isStreaming && !turn.answer ? (
          <p role="status" className="flex items-center gap-3 text-body-medium text-on-surface-variant">
            <CircularProgress className="size-5 text-primary" />
            {turn.stage === "retrieving"
              ? "Searching the case documents…"
              : turn.stage === "reading" && turn.group
                ? turn.group.done === turn.group.total
                  ? `Group ${turn.group.done} of ${turn.group.total}: writing the final answer with ${modelLabel}…`
                  : `Reading group ${turn.group.done} of ${turn.group.total} with ${modelLabel}, revising the answer…`
                : `Writing with ${modelLabel}…`}
          </p>
        ) : null}
        {turn.answer ? <Markdown>{turn.answer}</Markdown> : null}
        {turn.warnings.map((warning) => (
          <Notice key={warning} tone="warning" title={warning} />
        ))}
        {turn.error ? (
          <Notice
            tone="error"
            title={turn.error}
            action={
              <Button variant="text" onClick={onDismiss}>
                Dismiss
              </Button>
            }
          />
        ) : null}
        {turn.sources.length ? (
          <ExpansionPanel
            summary="Retrieved context used for this answer"
            className="bg-surface-container-low"
          >
            <SourcesList sources={turn.sources} />
          </ExpansionPanel>
        ) : null}
      </div>
    </article>
  );
}
