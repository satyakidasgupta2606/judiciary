import { api, encodeSegment } from "@/shared/lib/api";
import type { Job } from "./types";

export const jobsApi = {
  get: (jobId: string, signal?: AbortSignal) => api.get<Job>(`/jobs/${encodeSegment(jobId)}`, { signal }),
  cancel: (jobId: string) => api.post<Job>(`/jobs/${encodeSegment(jobId)}/cancel`),
  listActive: (caseId: string, signal?: AbortSignal) =>
    api.get<Job[]>(`/cases/${encodeSegment(caseId)}/jobs?is_active=true`, { signal }),
};
