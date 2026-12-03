import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jobKeys } from "@/features/jobs/hooks";
import { analysesApi } from "./api";
import type { AnalysisCreate } from "./types";

export const analysisKeys = {
  all: (caseId: string) => ["analyses", caseId] as const,
  list: (caseId: string, judgementFilename: string) => ["analyses", caseId, judgementFilename] as const,
  judgements: (caseId: string) => ["judgements", caseId] as const,
};

export function useJudgements(caseId: string) {
  return useQuery({
    queryKey: analysisKeys.judgements(caseId),
    queryFn: ({ signal }) => analysesApi.listJudgements(caseId, signal),
  });
}

export function useAnalyses(caseId: string, judgementFilename: string | null) {
  return useQuery({
    queryKey: analysisKeys.list(caseId, judgementFilename ?? ""),
    queryFn: ({ signal }) => analysesApi.list(caseId, judgementFilename ?? "", signal),
    enabled: judgementFilename !== null,
  });
}

export function useStartAnalysis(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AnalysisCreate) => analysesApi.start(caseId, body),
    onSuccess: (job) => queryClient.setQueryData(jobKeys.detail(job.id), job),
  });
}

export function useDeleteAnalysis(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (analysisId: string) => analysesApi.delete(caseId, analysisId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: analysisKeys.all(caseId) }),
  });
}
