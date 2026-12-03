import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { userKeys } from "@/features/users/hooks";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { documentsApi } from "../api";
import { isEmbedding, useDeleteDocument, useDocuments, useEmbedDocument } from "../hooks";
import type { Document } from "../types";
import { DocumentRow } from "./DocumentRow";

type DocumentListProps = {
  caseId: string;
  category: string;
  emptyText: string;
  getTitle?: (document: Document) => string;
  renderDetails?: (document: Document) => ReactNode;
};

export function DocumentList({ caseId, category, emptyText, getTitle, renderDetails }: DocumentListProps) {
  const documents = useDocuments(caseId, category);
  const deleteDocument = useDeleteDocument(caseId);
  const embedDocument = useEmbedDocument(caseId);
  const showSnackbar = useSnackbar();
  const queryClient = useQueryClient();
  const [downloadError, setDownloadError] = useState<unknown>(null);

  // When embedding finishes, refresh Token Usage and the balance: embedding is charged.
  const embeddingCount = documents.data?.filter(isEmbedding).length ?? 0;
  const previousEmbeddingCount = useRef(embeddingCount);
  useEffect(() => {
    if (embeddingCount < previousEmbeddingCount.current) {
      void queryClient.invalidateQueries({ queryKey: userKeys.usage });
    }
    previousEmbeddingCount.current = embeddingCount;
  }, [embeddingCount, queryClient]);

  if (documents.isPending) return <LoadingState label="Loading documents…" />;
  if (documents.isError) {
    return (
      <ErrorNotice
        error={documents.error}
        title="Could not load documents"
        onRetry={() => void documents.refetch()}
      />
    );
  }
  if (!documents.data.length) return <EmptyState>{emptyText}</EmptyState>;

  return (
    <div className="flex flex-col gap-2">
      <ErrorNotice
        error={downloadError ?? embedDocument.error ?? deleteDocument.error}
        title="That didn't work"
      />
      <ul className="flex flex-col divide-y divide-outline-variant rounded-medium border border-outline-variant">
        {documents.data.map((document) => (
          <DocumentRow
            key={document.id}
            document={document}
            title={getTitle ? getTitle(document) : document.filename}
            details={renderDetails?.(document)}
            isDeleting={deleteDocument.isPending && deleteDocument.variables.filename === document.filename}
            isStartingEmbed={
              embedDocument.isPending && embedDocument.variables.filename === document.filename
            }
            onEmbed={() =>
              embedDocument.mutate(
                { category: document.category, filename: document.filename },
                { onSuccess: () => showSnackbar(`Embedding ${document.filename}…`) },
              )
            }
            onDownload={() => {
              setDownloadError(null);
              documentsApi.download(caseId, document.category, document.filename).catch(setDownloadError);
            }}
            onDelete={() =>
              deleteDocument.mutate(
                { category: document.category, filename: document.filename },
                { onSuccess: () => showSnackbar(`Deleted ${document.filename}`) },
              )
            }
          />
        ))}
      </ul>
    </div>
  );
}
