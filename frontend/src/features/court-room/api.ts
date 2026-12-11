import { api, encodeSegment } from "@/shared/lib/api";
import type { CourtArguments } from "@/features/join/api";
import type { CourtRoomHearing, CourtRoomToday, RetrievalSettings } from "./types";

export const courtRoomApi = {
  today: (signal?: AbortSignal) => api.get<CourtRoomToday>("/court-room/today", { signal }),
  /** The Lead Judge ends the hearing: the arguments are merged into Court Proceedings. */
  end: (hearingId: string) =>
    api.post<CourtArguments>(`/court-room/hearings/${encodeSegment(hearingId)}/end`, {}),
  /** The Lead Judge's Retrieval settings: the hearing's AI answers everyone's questions with them. */
  saveRetrieval: (hearingId: string, settings: RetrievalSettings) =>
    api.put<RetrievalSettings>(`/court-room/hearings/${encodeSegment(hearingId)}/retrieval`, settings),
  hearing: (hearingId: string, signal?: AbortSignal) =>
    api.get<CourtRoomHearing>(`/court-room/hearings/${encodeSegment(hearingId)}`, { signal }),
};
