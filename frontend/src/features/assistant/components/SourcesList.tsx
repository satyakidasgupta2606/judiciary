import { useActiveCase } from "@/features/cases/hooks";
import { useFolderLabel } from "@/features/documents/hooks";
import type { Source, StreamSource } from "../types";

export function SourcesList({ sources }: { sources: (Source | StreamSource)[] }) {
  const getFolderLabel = useFolderLabel(useActiveCase().id);
  if (!sources.length) {
    return (
      <p className="text-body-small text-on-surface-variant">
        No supporting documents were found in the selected folders.
      </p>
    );
  }
  return (
    <ol className="flex flex-col gap-2">
      {sources.map((source) => (
        <li
          key={source.citation_number}
          className="min-w-0 rounded-small bg-surface-container-high p-3 text-body-small"
        >
          <p className="text-label-medium">
            [{source.citation_number}] {getFolderLabel(source.category)} — {source.filename}{" "}
            <span className="text-on-surface-variant">· score {source.score.toFixed(3)}</span>
          </p>
          {"text" in source ? (
            <p className="mt-1 line-clamp-6 whitespace-pre-wrap text-on-surface-variant">{source.text}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
