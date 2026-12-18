import { api, encodeSegment } from "@/shared/lib/api";
import type { CourtArguments } from "@/features/join/api";
import type { CourtRoomHearing, CourtRoomToday, Floor, FloorCreate, RetrievalSettings } from "./types";

export const courtRoomApi = {
  today: (signal?: AbortSignal) => api.get<CourtRoomToday>("/court-room/today", { signal }),
  /** The Lead Judge ends the hearing: the arguments are merged into Court Proceedings. */
  /** The Lead Judge calls on an advocate (null: ends the call); their page highlights their name. */
  /** Call on an advocate (with a time limit or none), give them more time, or end the call. */
  callOn: (hearingId: string, body: FloorCreate) =>
    api.put<Floor | null>(`/court-room/hearings/${encodeSegment(hearingId)}/floor`, body),
  end: (hearingId: string) =>
    api.post<CourtArguments>(`/court-room/hearings/${encodeSegment(hearingId)}/end`, {}),
  /** The Lead Judge's Retrieval settings: the hearing's AI answers everyone's questions with them. */
  saveRetrieval: (hearingId: string, settings: RetrievalSettings) =>
    api.put<RetrievalSettings>(`/court-room/hearings/${encodeSegment(hearingId)}/retrieval`, settings),
  hearing: (hearingId: string, signal?: AbortSignal) =>
    api.get<CourtRoomHearing>(`/court-room/hearings/${encodeSegment(hearingId)}`, { signal }),
};
