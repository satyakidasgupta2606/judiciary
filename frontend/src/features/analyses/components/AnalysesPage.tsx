import { useQueryClient } from "@tanstack/react-query";
import { useMeta } from "@/shared/hooks/useMeta";
import { useEffect, useState } from "react";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { SelectField } from "@/shared/components/SelectField";
import {
  RetrievalSettingsForm,
  RetrievalSummary,
} from "@/features/preferences/components/RetrievalSettingsForm";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useActiveCase } from "@/features/cases/hooks";
import { JobProgress } from "@/features/jobs/components/JobProgress";
import { isJobActive, useActiveJob, useJob } from "@/features/jobs/hooks";
import { usePreferences } from "@/features/preferences/hooks";
import { userKeys } from "@/features/users/hooks";
import { analysisKeys, useAnalyses, useDeleteAnalysis, useJudgements, useStartAnalysis } from "../hooks";
import { AnalysisItem } from "./AnalysisItem";
import { AnalysisPromptNote } from "./AnalysisPromptNote";

function readAnalysisId(result: Record<string, unknown> | null | undefined): string | null {
  return typeof result?.analysis_id === "string" ? result.analysis_id : null;
}

export function AnalysesPage() {
  const legalCase = useActiveCase();
  const meta = useMeta();
  const queryClient = useQueryClient();
  const { modelId, modelLabel, thinkingLevel, rerankModelId, analysisMaxOutputTokens } = usePreferences();
  const judgements = useJudgements(legalCase.id);
  const [chosenFilename, setChosenFilename] = useState<string | null>(null);
  const filename = chosenFilename ?? judgements.data?.[0]?.filename ?? null;
  const analyses = useAnalyses(legalCase.id, filename);
  const startAnalysis = useStartAnalysis(legalCase.id);
  const deleteAnalysis = useDeleteAnalysis(legalCase.id);
  const showSnackbar = useSnackbar();
  const resumedJob = useActiveJob(legalCase.id, ["analyze_judgement"]);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId ?? resumedJob.data?.id ?? null);
  const isRunning = isJobActive(job.data);
  const newestAnalysisId = job.data?.status === "done" ? readAnalysisId(job.data.result) : null;

  const finishedStatus = job.data && !isRunning ? job.data.status : null;
  useEffect(() => {
    if (finishedStatus === "done") {
      void queryClient.invalidateQueries({ queryKey: analysisKeys.all(legalCase.id) });
      void queryClient.invalidateQueries({ queryKey: userKeys.usage });
    }
  }, [finishedStatus, queryClient, legalCase.id]);

  if (judgements.isPending) return <LoadingState label="Loading judgements…" />;
  if (judgements.isError) {
    return (
      <ErrorNotice
        error={judgements.error}
        title="Could not list judgements"
        onRetry={() => void judgements.refetch()}
      />
    );
  }

  const disabledReason = !modelId
    ? "Choose an available model in Settings."
    : isRunning
      ? "An analysis is already running."
      : null;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Analyze judgement"
        supportingText="A retired Supreme Court judge persona critiques the judgement, grounded in this case's proceedings, writ petition, affidavits, the Constitution, acts and previous judgements."
      />
      {!judgements.data.length ? (
        <EmptyState>No judgements yet. Upload one under Documents → Judgement.</EmptyState>
      ) : (
        <>
          <Card className="flex flex-col gap-4">
            <SelectField
              label="Judgement to analyze"
              value={filename ?? ""}
              onChange={(event) => setChosenFilename(event.target.value)}
            >
              {judgements.data.map((judgement) => (
                <option key={judgement.filename} value={judgement.filename}>
                  {judgement.filename}
                </option>
              ))}
            </SelectField>
            <ExpansionPanel summary={<RetrievalSummary hasChunkCount={false} />} icon="tune">
              <div className="flex flex-col gap-3">
                <p className="text-body-small text-on-surface-variant">
                  Uses Ask AI&apos;s re-ranker; Max Token here is this page&apos;s own. The analysis reads the
                  whole judgement and adds the {meta.data?.analysis_passage_count ?? "most"} most related
                  passages from the case&apos;s other folders, found with one similarity search on the
                  judgement&apos;s opening, so there is no chunks, material or search setting here.
                </p>
                <RetrievalSettingsForm hasChunkCount={false} />
              </div>
            </ExpansionPanel>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                icon="gavel"
                disabledReason={!filename ? "Upload a judgement first." : disabledReason}
                isLoading={startAnalysis.isPending}
                onClick={() => {
                  if (filename && modelId) {
                    startAnalysis.mutate(
                      {
                        judgement_filename: filename,
                        model_id: modelId,
                        thinking_level: thinkingLevel,
                        rerank_model_id: rerankModelId,
                        max_output_tokens: analysisMaxOutputTokens,
                      },
                      { onSuccess: (started) => setJobId(started.id) },
                    );
                  }
                }}
              >
                Analyze judgement
              </Button>
              <span className="text-body-small text-on-surface-variant">
                {disabledReason ??
                  `Model: ${modelLabel}. Long judgements are read in parts, which takes longer.`}
              </span>
            </div>
            <ErrorNotice error={startAnalysis.error} title="Could not start the analysis" />
            {job.data ? <JobProgress job={job.data} /> : null}
          </Card>

          <section aria-labelledby="saved-analyses-heading" className="flex flex-col gap-3">
            <h3 id="saved-analyses-heading" className="text-title-medium">
              Saved analyses of {filename}
            </h3>
            {analyses.isPending ? <LoadingState label="Loading saved analyses…" /> : null}
            <ErrorNotice error={analyses.error ?? deleteAnalysis.error} title="Saved analyses" />
            {analyses.isSuccess && !analyses.data.length ? (
              <EmptyState>No saved analyses for this judgement yet.</EmptyState>
            ) : null}
            <ul className="flex flex-col gap-3">
              {analyses.data?.map((analysis) => (
                <AnalysisItem
                  key={analysis.id}
                  analysis={analysis}
                  caseId={legalCase.id}
                  isDefaultOpen={analysis.id === newestAnalysisId}
                  isDeleting={deleteAnalysis.isPending && deleteAnalysis.variables === analysis.id}
                  onDelete={() =>
                    deleteAnalysis.mutate(analysis.id, { onSuccess: () => showSnackbar("Analysis deleted") })
                  }
                />
              ))}
            </ul>
          </section>
        </>
      )}
      <AnalysisPromptNote />
    </div>
  );
}
