import type { JobRead } from "@/shared/api/types";
import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import type { WritPetition, WritPetitionCreate, WritPetitionSummary, WritSection } from "./types";

const casePath = (caseId: string) => `/cases/${encodeSegment(caseId)}/writ-petitions`;

export const writPetitionsApi = {
  /** The default prompt of each section, in order. */
  prompts: (signal?: AbortSignal) => api.get<WritSection[]>("/writ-petition-prompts", { signal }),
  search: (caseId: string, query: string, signal?: AbortSignal) =>
    api.get<WritPetitionSummary[]>(`${casePath(caseId)}?q=${encodeURIComponent(query)}`, { signal }),
  get: (caseId: string, petitionId: string, signal?: AbortSignal) =>
    api.get<WritPetition>(`${casePath(caseId)}/${encodeSegment(petitionId)}`, { signal }),
  /** Create Petition: a background job (scan the inputs, draft each section, save the PDF). */
  create: (caseId: string, body: WritPetitionCreate) =>
    api.post<JobRead>(casePath(caseId), body, { headers: { "Idempotency-Key": createIdempotencyKey() } }),
  delete: (caseId: string, petitionId: string) =>
    api.delete(`${casePath(caseId)}/${encodeSegment(petitionId)}`),
};
