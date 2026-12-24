import { Checkbox } from "@/shared/components/Checkbox";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { useEmbeddings } from "@/features/embeddings/hooks";
import { useFolderLabel } from "@/features/documents/hooks";
import { inputKey } from "../inputs";

const STATUS_TEXT = {
  not_cleaned: "Not scanned yet",
  pending: "Scanned",
  embedded: "Scanned and embedded",
} as const;

/** The case's documents, to tick the ones the petition is drafted from. */
export function InputDocuments({
  caseId,
  chosen,
  onChange,
}: {
  caseId: string;
  chosen: ReadonlySet<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  const documents = useEmbeddings(caseId);
  const folderLabel = useFolderLabel(caseId);
  if (documents.isPending) return <LoadingState label="Loading the case's documents…" />;
  if (documents.isError) return <ErrorNotice error={documents.error} title="Couldn't list the documents" />;
  const items = documents.data.items;
  if (!items.length)
    return <EmptyState>No documents in this case yet: upload the input files above.</EmptyState>;
  const toggle = (key: string, isOn: boolean) => {
    const next = new Set(chosen);
    if (isOn) next.add(key);
    else next.delete(key);
    onChange(next);
  };
  return (
    <ul aria-label="Input documents" className="flex flex-col">
      {items.map((item) => {
        const key = inputKey(item.category, item.filename);
        return (
          <li key={key}>
            <Checkbox
              label={item.filename}
              supportingText={`${folderLabel(item.category)} · ${STATUS_TEXT[item.status]}`}
              checked={chosen.has(key)}
              onChange={(event) => toggle(key, event.target.checked)}
            />
          </li>
        );
      })}
    </ul>
  );
}
