import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Notice } from "@/shared/components/Notice";
import { formatNumber } from "@/shared/lib/format";
import type { PromptPart } from "@/shared/lib/prompt";

type PromptViewProps = {
  parts: PromptPart[];
  /** Which parts start open (default: the last one, the part with the material). */
  isOpen?: (index: number) => boolean;
  /** Said when any part was cut to fit storage or the view. */
  truncatedNote?: string;
  /** Model calls the parts were sent in (a long document's summary takes several). */
  callCount?: number;
};

/** A prompt as sent to a model, part by part, each in a panel with its size. */
export function PromptView({ parts, isOpen, truncatedNote, callCount }: PromptViewProps) {
  const totalChars = parts.reduce((total, part) => total + part.content.length, 0);
  return (
    <div className="flex flex-col gap-2">
      <p>
        {callCount === undefined
          ? `Sent in ${parts.length} parts`
          : `${callCount} model ${callCount === 1 ? "call" : "calls"}, ${parts.length} messages`}
        , {formatNumber(totalChars)} characters in all (about {formatNumber(Math.round(totalChars / 4))}{" "}
        tokens).
      </p>
      {truncatedNote && parts.some((part) => part.isTruncated) ? (
        <Notice tone="warning" title="Cut to fit">
          {truncatedNote}
        </Notice>
      ) : null}
      {parts.map((part, index) => (
        <ExpansionPanel
          key={index}
          summary={`${part.title} · ${formatNumber(part.content.length)} characters`}
          isDefaultOpen={isOpen ? isOpen(index) : index === parts.length - 1}
          className="bg-surface-container-low"
        >
          <pre className="max-h-[60vh] overflow-auto font-mono text-body-small break-words whitespace-pre-wrap text-on-surface">
            {part.content}
          </pre>
        </ExpansionPanel>
      ))}
    </div>
  );
}
