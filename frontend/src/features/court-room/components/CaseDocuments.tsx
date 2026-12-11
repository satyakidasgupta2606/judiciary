import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { joinApi, joinKeys } from "@/features/join/api";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { MultiSelectField } from "@/shared/components/MultiSelectField";
import { ScrollingRow, ScrollingRows } from "@/shared/components/ScrollingRows";

/**
 * The case's documents for everyone on the hearing (Lead Judge, bench and advocates alike):
 * choose folders (all to start), then open or download any document in them.
 */
export function CaseDocuments({ token }: { token: string }) {
  const folders = useQuery({
    queryKey: joinKeys.folders(token),
    queryFn: ({ signal }) => joinApi.folders(token, signal),
  });
  // null until the user changes the choice: then every folder is chosen.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const selected = chosen ?? (folders.data ?? []).map((folder) => folder.name);
  const labelOf = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  const lists = useQueries({
    queries: selected.map((category) => ({
      queryKey: joinKeys.documents(token, category),
      queryFn: ({ signal }: { signal: AbortSignal }) => joinApi.documents(token, category, signal),
    })),
  });
  const documents = lists.flatMap((list) => list.data ?? []);
  const isLoading = folders.isPending || lists.some((list) => list.isPending);
  const [actionError, setActionError] = useState<unknown>(null);

  const run = (action: Promise<unknown>) => {
    setActionError(null);
    action.catch(setActionError);
  };

  return (
    <section aria-label="Documents" className="flex flex-col gap-2">
      <h3 className="text-title-small text-on-surface">Documents</h3>
      <MultiSelectField
        label="Show documents from these folders"
        options={(folders.data ?? []).map((folder) => ({ value: folder.name, label: folder.label }))}
        selected={selected}
        onChange={setChosen}
        placeholder="Choose folders…"
      />
      <ErrorNotice
        error={folders.error ?? lists.find((list) => list.error)?.error}
        title="Couldn't list the documents"
      />
      <ErrorNotice error={actionError} title="Couldn't open the document" />
      {isLoading ? (
        <LoadingState label="Loading documents…" />
      ) : documents.length ? (
        <ScrollingRows label="Case documents">
          {documents.map((document) => (
            <ScrollingRow key={`${document.category}/${document.filename}`}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body-large text-on-surface">{document.filename}</span>
                <span className="truncate text-body-small text-on-surface-variant">
                  {labelOf.get(document.category) ?? document.category}
                </span>
              </span>
              <IconButton
                icon="openInNew"
                label={`Open ${document.filename}`}
                onClick={() => run(joinApi.open(token, document.category, document.filename))}
              />
              <IconButton
                icon="download"
                label={`Download ${document.filename}`}
                onClick={() => run(joinApi.download(token, document.category, document.filename))}
              />
            </ScrollingRow>
          ))}
        </ScrollingRows>
      ) : (
        <p className="text-body-medium text-on-surface-variant">
          {selected.length ? "No documents in these folders." : "Choose a folder to see its documents."}
        </p>
      )}
    </section>
  );
}
