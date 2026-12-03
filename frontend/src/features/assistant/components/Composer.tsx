import { useId, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { cn } from "@/shared/lib/cn";
import { fieldStyles } from "@/shared/components/fieldStyles";

type ComposerProps = {
  isStreaming: boolean;
  disabledReason: string | null;
  onAsk: (question: string) => void;
  onStop: () => void;
};

const QUESTION_MAX_CHARS = 8000;

export function Composer({ isStreaming, disabledReason, onAsk, onStop }: ComposerProps) {
  const [draft, setDraft] = useState("");
  const inputId = useId();
  const hintId = useId();
  const isEmpty = !draft.trim();

  function handleSubmit(event?: SyntheticEvent) {
    event?.preventDefault();
    if (isEmpty || disabledReason || isStreaming) return;
    onAsk(draft.trim());
    setDraft("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) handleSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="sticky bottom-0 flex flex-col gap-2 bg-surface pt-3 pb-4">
      <label htmlFor={inputId} className="sr-only">
        Your question or instructions
      </label>
      <textarea
        id={inputId}
        aria-describedby={hintId}
        className={cn(fieldStyles, "min-h-24 resize-y bg-surface-container-lowest")}
        placeholder="e.g. Draft an interim order on the maintainability of this petition…"
        value={draft}
        maxLength={QUESTION_MAX_CHARS}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <div className="flex items-center justify-between gap-3">
        <span id={hintId} className="text-body-small text-on-surface-variant">
          {disabledReason ?? "Ctrl + Enter to send"}
        </span>
        {isStreaming ? (
          <Button variant="tonal" icon="stop" onClick={onStop}>
            Stop
          </Button>
        ) : (
          <Button
            type="submit"
            icon="send"
            disabledReason={disabledReason ?? (isEmpty ? "Type a question first." : null)}
          >
            Ask
          </Button>
        )}
      </div>
    </form>
  );
}
