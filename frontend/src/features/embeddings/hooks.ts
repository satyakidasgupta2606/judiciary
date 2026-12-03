import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jobKeys } from "@/features/jobs/hooks";
import { useChunking } from "@/features/preferences/hooks";
import { embeddingsApi } from "./api";
import type { EmbeddingJobCreate } from "./types";

export const embeddingKeys = { list: (caseId: string) => ["embeddings", caseId] as const };

export function useEmbeddings(caseId: string) {
  return useQuery({
    queryKey: embeddingKeys.list(caseId),
    queryFn: ({ signal }) => embeddingsApi.list(caseId, signal),
  });
}

export function useStartEmbeddingJob(caseId: string) {
  const queryClient = useQueryClient();
  const chunking = useChunking();
  return useMutation({
    mutationFn: (body: EmbeddingJobCreate) => embeddingsApi.startJob(caseId, { ...body, ...chunking }),
    onSuccess: (job) => {
      queryClient.setQueryData(jobKeys.detail(job.id), job);
      void queryClient.invalidateQueries({ queryKey: jobKeys.active(caseId) });
    },
  });
}
