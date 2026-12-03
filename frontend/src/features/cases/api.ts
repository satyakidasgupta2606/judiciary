import { api, encodeSegment } from "@/shared/lib/api";
import type { Case, CaseCreate, CasePage, CaseUpdate } from "./types";

const PAGE_SIZE = 25;

export const casesApi = {
  list: (query: string, cursor: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), query });
    if (cursor) params.set("cursor", cursor);
    return api.get<CasePage>(`/cases?${params.toString()}`, { signal });
  },
  get: (caseId: string, signal?: AbortSignal) => api.get<Case>(`/cases/${encodeSegment(caseId)}`, { signal }),
  create: (body: CaseCreate) => api.post<Case>("/cases", body),
  update: (caseId: string, body: CaseUpdate) => api.put<Case>(`/cases/${encodeSegment(caseId)}`, body),
};
