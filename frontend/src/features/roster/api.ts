import { api, encodeSegment } from "@/shared/lib/api";
import type { Hearing, HearingCreate, HearingReschedule, HearingUpdate } from "./types";

export const rosterApi = {
  /** month: YYYY-MM */
  listMonth: (month: string, signal?: AbortSignal) =>
    api.get<Hearing[]>(`/roster?month=${encodeURIComponent(month)}`, { signal }),
  /** date: YYYY-MM-DD */
  listDay: (date: string, signal?: AbortSignal) =>
    api.get<Hearing[]>(`/roster?date=${encodeURIComponent(date)}`, { signal }),
  /** Every hearing of one saved case, on any date. */
  listCase: (caseId: string, signal?: AbortSignal) =>
    api.get<Hearing[]>(`/roster?case_id=${encodeURIComponent(caseId)}`, { signal }),
  schedule: (body: HearingCreate) => api.post<Hearing>("/roster", body),
  update: (hearingId: string, body: HearingUpdate) =>
    api.put<Hearing>(`/roster/${encodeSegment(hearingId)}`, body),
  reschedule: (hearingId: string, body: HearingReschedule) =>
    api.post<Hearing>(`/roster/${encodeSegment(hearingId)}/reschedule`, body),
  delete: (hearingId: string) => api.delete(`/roster/${encodeSegment(hearingId)}`),
};
