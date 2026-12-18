import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { joinApi, joinKeys, type CourtSource } from "@/features/join/api";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";

const SUMMARY_SUFFIX = / - Summary\.txt$/; // a saved summary, searched in place of its document

/** The documents an AI question or argument cites, by number, each to open or download. */
export function CitesDialog({
  token,
  sources,
  onClose,
  title = "Cited documents",
}: {
  token: string;
  title?: string;
  /** null: closed. */
  sources: CourtSource[] | null;
  onClose: () => void;
}) {
  const folders = useQuery({
    queryKey: joinKeys.folders(token),
    queryFn: ({ signal }) => joinApi.folders(token, signal),
    enabled: sources !== null,
  });
  const labelOf = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  const [error, setError] = useState<unknown>(null);
  const run = (action: Promise<unknown>) => {
    setError(null);
    action.catch(setError);
  };

  return (
    <Dialog
      isOpen={sources !== null}
      onClose={onClose}
      title={title}
      actions={
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      }
    >
      <ErrorNotice error={error} title="Couldn't open the document" />
      <ol className="flex flex-col divide-y divide-outline-variant">
        {(sources ?? []).map((source) => {
          const isSummary = SUMMARY_SUFFIX.test(source.filename);
          return (
            <li key={source.citation_number} className="flex items-center gap-3 py-2">
              <span className="w-9 shrink-0 text-label-large text-primary tabular-nums">
                [{source.citation_number}]
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-medium break-words text-on-surface">{source.filename}</span>
                <span className="text-body-small text-on-surface-variant">
                  {labelOf.get(source.category) ?? source.category}
                  {isSummary ? " · saved summary" : ""}
                </span>
              </span>
              {isSummary ? null : (
                <>
                  <IconButton
                    icon="openInNew"
                    label={`Open ${source.filename}`}
                    onClick={() => run(joinApi.open(token, source.category, source.filename))}
                  />
                  <IconButton
                    icon="download"
                    label={`Download ${source.filename}`}
                    onClick={() => run(joinApi.download(token, source.category, source.filename))}
                  />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}
