import { formatDateTime } from "@/shared/lib/format";

export function QuestionBubble({ text, askedAt }: { text: string; askedAt?: string | null }) {
  return (
    <div className="ml-auto max-w-[85%] rounded-large rounded-tr-extra-small bg-primary-container px-4 py-3 text-on-primary-container">
      <p className="sr-only">You asked:</p>
      <p className="text-body-large whitespace-pre-wrap">{text}</p>
      {askedAt ? <p className="mt-1 text-right text-body-small">{formatDateTime(askedAt)}</p> : null}
    </div>
  );
}
