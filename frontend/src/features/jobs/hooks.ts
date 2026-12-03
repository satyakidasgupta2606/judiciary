import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jobsApi } from "./api";
import type { Job, JobType } from "./types";

export const jobKeys = {
  detail: (jobId: string | null) => ["jobs", "detail", jobId] as const,
  active: (caseId: string) => ["jobs", "active", caseId] as const,
};

const POLL_START_MS = 1000;
const POLL_MAX_MS = 5000;

export const isJobActive = (job: Job | undefined) => job?.status === "queued" || job?.status === "running";

/** Polls a job until it finishes, backing off from 1 s to 5 s (§13.1). */
export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: jobKeys.detail(jobId),
    queryFn: ({ signal }) => jobsApi.get(jobId ?? "", signal),
    enabled: jobId !== null,
    refetchInterval: (query) =>
      !query.state.data || isJobActive(query.state.data)
        ? Math.min(POLL_START_MS * 1.25 ** query.state.dataUpdateCount, POLL_MAX_MS)
        : false,
  });
}

/** A job still running for this case (e.g. after a page reload), to resume showing its progress. */
export function useActiveJob(caseId: string, types: JobType[]) {
  return useQuery({
    queryKey: jobKeys.active(caseId),
    queryFn: ({ signal }) => jobsApi.listActive(caseId, signal),
    select: (jobs) => jobs.find((job) => types.includes(job.type)) ?? null,
  });
}

export function useCancelJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => jobsApi.cancel(jobId),
    onSuccess: (job) => queryClient.setQueryData(jobKeys.detail(job.id), job),
  });
}
