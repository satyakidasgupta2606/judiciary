import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { userKeys } from "@/features/users/hooks";
import { Link } from "react-router";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { documentsApi } from "../api";
import { isEmbedding, useCleanDocument, useDeleteDocument, useDocuments, useEmbedDocument } from "../hooks";
import type { Document } from "../types";
import { DocumentRow } from "./DocumentRow";
import { SummaryDialog } from "./SummaryDialog";
import { SummaryPromptDialog } from "./SummaryPromptDialog";
import { placeSummariesUnderOriginals } from "../ordering";
import { useMeta } from "@/shared/hooks/useMeta";
import { FiledByDialog } from "./FiledByDialog";
import { ProceedingPeopleDialog } from "./ProceedingPeopleDialog";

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
  const cleanDocument = useCleanDocument(caseId);
  const showSnackbar = useSnackbar();
  const queryClient = useQueryClient();
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const [summarizing, setSummarizing] = useState<Document | null>(null);
  const [promptOf, setPromptOf] = useState<Document | null>(null);
  const [editingFiledBy, setEditingFiledBy] = useState<Document | null>(null);
  const [editingPeople, setEditingPeople] = useState<Document | null>(null);
  const meta = useMeta();
  const isFiledByFolder = meta.data?.filed_by_categories.includes(category) ?? false;
  const isProceedings = category === meta.data?.court_proceedings_category;
  const [openSummaries, setOpenSummaries] = useState<ReadonlySet<string>>(new Set());

  function toggleSummary(filename: string) {
    setOpenSummaries((open) => {
      const next = new Set(open);
      if (next.has(filename)) next.delete(filename);
      else next.add(filename);
      return next;
    });
  }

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
  const outdatedCount = documents.data.filter((document) => document.embedding_status === "outdated").length;

  return (
    <div className="flex flex-col gap-2">
      {outdatedCount ? (
        <Notice
          tone="warning"
          title={`${outdatedCount} ${outdatedCount === 1 ? "document needs" : "documents need"} embedding again`}
        >
          {outdatedCount === 1 ? "It was" : "They were"} embedded with an older Embed model, so Ask AI doesn't
          search {outdatedCount === 1 ? "it" : "them"}. Use each row's embed icon, or{" "}
          <Link className="text-primary underline" to={`/cases/${encodeURIComponent(caseId)}/embeddings`}>
            Embed/Manage → Embed pending
          </Link>{" "}
          to do them all.
        </Notice>
      ) : null}
      <ErrorNotice
        error={downloadError ?? cleanDocument.error ?? embedDocument.error ?? deleteDocument.error}
        title="That didn't work"
      />
      <ul className="flex flex-col divide-y divide-outline-variant rounded-medium border border-outline-variant">
        {placeSummariesUnderOriginals(documents.data)
          .filter(({ underOriginal }) => underOriginal === null || openSummaries.has(underOriginal))
          .map(({ document, isSummary, hasSummary }) => (
            <DocumentRow
              key={document.id}
              document={document}
              isSummary={isSummary}
              hasSummary={hasSummary}
              isSummaryOpen={openSummaries.has(document.filename)}
              onToggleSummary={() => toggleSummary(document.filename)}
              title={getTitle ? getTitle(document) : document.filename}
              details={renderDetails?.(document)}
              isDeleting={deleteDocument.isPending && deleteDocument.variables.filename === document.filename}
              isStartingEmbed={
                embedDocument.isPending && embedDocument.variables.filename === document.filename
              }
              onSummarize={() => setSummarizing(document)}
              onShowPrompt={() => setPromptOf(document)}
              onEditDetails={
                isFiledByFolder
                  ? () => setEditingFiledBy(document)
                  : isProceedings
                    ? () => setEditingPeople(document)
                    : undefined
              }
              editLabel={isProceedings ? "Edit the hearing details of" : "Edit who filed"}
              isStartingClean={
                cleanDocument.isPending && cleanDocument.variables.filename === document.filename
              }
              onClean={() =>
                cleanDocument.mutate(
                  { category: document.category, filename: document.filename },
                  { onSuccess: () => showSnackbar(`Checking ${document.filename} for pages to clean…`) },
                )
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
              onDownloadCleaned={() => {
                setDownloadError(null);
                documentsApi
                  .downloadCleaned(caseId, document.category, document.filename)
                  .catch(setDownloadError);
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
      {/* Mounted only while open: it reads the open case's parties. */}
      {editingPeople ? (
        <ProceedingPeopleDialog document={editingPeople} onClose={() => setEditingPeople(null)} />
      ) : null}
      {editingFiledBy ? (
        <FiledByDialog document={editingFiledBy} onClose={() => setEditingFiledBy(null)} />
      ) : null}
      <SummaryPromptDialog caseId={caseId} document={promptOf} onClose={() => setPromptOf(null)} />
      <SummaryDialog
        caseId={caseId}
        document={summarizing}
        onClose={() => setSummarizing(null)}
        onSaved={(filename) => setOpenSummaries((open) => new Set(open).add(filename))}
      />
    </div>
  );
}
