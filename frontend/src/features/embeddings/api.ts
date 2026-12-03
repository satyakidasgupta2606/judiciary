import type { JobRead } from "@/shared/api/types";
import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import type { DocumentEmbeddings, EmbeddingJobCreate } from "./types";

export const embeddingsApi = {
  list: (caseId: string, signal?: AbortSignal) =>
    api.get<DocumentEmbeddings>(`/cases/${encodeSegment(caseId)}/document-embeddings`, { signal }),
  startJob: (caseId: string, body: EmbeddingJobCreate) =>
    api.post<JobRead>(`/cases/${encodeSegment(caseId)}/embedding-jobs`, body, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
};
