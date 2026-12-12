import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { userKeys } from "@/features/users/hooks";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { ChunkingSettingsPanel } from "@/features/preferences/components/ChunkingSettings";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useActiveCase } from "@/features/cases/hooks";
import { useDeleteDocument, useFolderLabel } from "@/features/documents/hooks";
import { JobProgress } from "@/features/jobs/components/JobProgress";
import { isJobActive, useActiveJob, useJob } from "@/features/jobs/hooks";
import { embeddingKeys, useEmbeddings, useStartEmbeddingJob } from "../hooks";
import type { DocumentEmbedding, EmbeddingFailure } from "../types";
import { EmbeddingRow } from "./EmbeddingRow";
import { EmbeddingStat } from "./EmbeddingStat";

function groupByCategory(items: DocumentEmbedding[]): [string, DocumentEmbedding[]][] {
  const groups = new Map<string, DocumentEmbedding[]>();
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  return [...groups.entries()];
}

function getFailures(result: Record<string, unknown> | null | undefined): EmbeddingFailure[] {
  return Array.isArray(result?.failures) ? (result.failures as EmbeddingFailure[]) : [];
}

export function EmbeddingsPage() {
  const legalCase = useActiveCase();
  const queryClient = useQueryClient();
  const embeddings = useEmbeddings(legalCase.id);
  const startJob = useStartEmbeddingJob(legalCase.id);
  const deleteDocument = useDeleteDocument(legalCase.id);
  const getFolderLabel = useFolderLabel(legalCase.id);
  const showSnackbar = useSnackbar();
  const resumedJob = useActiveJob(legalCase.id, ["embed_pending", "reembed_all"]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [isRebuildOpen, setIsRebuildOpen] = useState(false);
  const job = useJob(jobId ?? resumedJob.data?.id ?? null);
  const isRunning = isJobActive(job.data);

  // Refresh the listing whenever a job finishes.
  const finishedStatus = job.data && !isRunning ? job.data.status : null;
  useEffect(() => {
    if (!finishedStatus) return;
    void queryClient.invalidateQueries({ queryKey: embeddingKeys.list(legalCase.id) });
    void queryClient.invalidateQueries({ queryKey: userKeys.usage }); // embedding is charged
  }, [finishedStatus, queryClient, legalCase.id]);

  if (embeddings.isPending) return <LoadingState label="Checking stored documents…" />;
  if (embeddings.isError) {
    return (
      <ErrorNotice
        error={embeddings.error}
        title="Could not read the index"
        onRetry={() => void embeddings.refetch()}
      />
    );
  }
  const summary = embeddings.data;
  const failures = getFailures(job.data?.result);
  const pendingReason =
    summary.pending_count === 0 ? "Nothing is pending." : isRunning ? "A job is already running." : null;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Embed / Manage"
        supportingText="Embed this case's stored documents into the assistant's search index."
      />
      <div className="grid grid-cols-2 gap-3 medium:grid-cols-4">
        <EmbeddingStat label="Total" value={summary.total_count} />
        <EmbeddingStat label="Embedded" value={summary.embedded_count} />
        <EmbeddingStat label="Pending" value={summary.pending_count} />
        <EmbeddingStat label="Not cleaned" value={summary.not_cleaned_count} />
      </div>
      {summary.not_cleaned_count ? (
        <p className="text-body-small text-on-surface-variant">
          PDFs not cleaned yet aren&apos;t embedded, here or by re-embedding everything: click the scanner
          icon on each in Documents first.
        </p>
      ) : null}

      <ChunkingSettingsPanel />
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            icon="bolt"
            disabledReason={pendingReason}
            isLoading={startJob.isPending && startJob.variables.mode === "pending"}
            onClick={() =>
              startJob.mutate(
                { mode: "pending", is_confirmed: false },
                { onSuccess: (started) => setJobId(started.id) },
              )
            }
          >
            Embed pending documents
          </Button>
          <Button
            variant="outlined"
            icon="sync"
            disabledReason={
              summary.total_count === 0
                ? "No documents stored yet."
                : isRunning
                  ? "A job is already running."
                  : null
            }
            isLoading={startJob.isPending && startJob.variables.mode === "all"}
            onClick={() => setIsRebuildOpen(true)}
          >
            Re-embed all
          </Button>
        </div>
        {/* Disabled controls are explained (§3.10.7). */}
        {pendingReason ? <p className="text-body-small text-on-surface-variant">{pendingReason}</p> : null}
      </Card>
      <ErrorNotice error={startJob.error ?? deleteDocument.error} title="That didn't work" />
      {job.data ? <JobProgress job={job.data} /> : null}
      {job.data?.status === "done" ? (
        <Notice
          tone={failures.length ? "warning" : "success"}
          title={`Embedded ${Number(job.data.result?.embedded_count ?? 0)} document(s).`}
        >
          {failures.length ? (
            <ul className="list-disc pl-5">
              {failures.map((failure) => (
                <li key={failure.category + failure.filename}>
                  {failure.filename} ({getFolderLabel(failure.category)}): {failure.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Notice>
      ) : null}

      {summary.total_count === 0 ? <EmptyState>No documents stored for this case yet.</EmptyState> : null}
      {groupByCategory(summary.items).map(([category, items]) => (
        <section key={category} aria-labelledby={`category-${category}`} className="flex flex-col gap-2">
          <h3 id={`category-${category}`} className="text-title-small">
            {getFolderLabel(category)}{" "}
            <span className="text-body-small text-on-surface-variant">
              ({items.filter((item) => item.status === "embedded").length} of {items.length} embedded)
            </span>
          </h3>
          <ul className="flex flex-col divide-y divide-outline-variant rounded-medium border border-outline-variant">
            {items.map((item) => (
              <EmbeddingRow
                key={item.filename}
                item={item}
                isDeleting={deleteDocument.isPending && deleteDocument.variables.filename === item.filename}
                onDelete={() =>
                  deleteDocument.mutate(
                    { category: item.category, filename: item.filename },
                    { onSuccess: () => showSnackbar(`Deleted ${item.filename}`) },
                  )
                }
              />
            ))}
          </ul>
        </section>
      ))}

      <ConfirmDialog
        isOpen={isRebuildOpen}
        title="Re-embed every document?"
        confirmLabel="Re-embed all"
        isDestructive={false}
        onCancel={() => setIsRebuildOpen(false)}
        onConfirm={() => {
          setIsRebuildOpen(false);
          startJob.mutate(
            { mode: "all", is_confirmed: true },
            { onSuccess: (started) => setJobId(started.id) },
          );
        }}
      >
        Every category's index is cleared and rebuilt from the stored documents. The assistant has less
        context until it finishes, and the embedding calls are billed again.
      </ConfirmDialog>
    </div>
  );
}
