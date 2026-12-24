import { api, encodeSegment } from "@/shared/lib/api";
import type { CourtArguments } from "@/features/join/api";
import type {
  CourtRoomHearing,
  CourtRoomPrevious,
  CourtRoomToday,
  CrossExam,
  CrossExamStart,
  Floor,
  FloorCreate,
  RetrievalSettings,
} from "./types";

export const courtRoomApi = {
  today: (signal?: AbortSignal) => api.get<CourtRoomToday>("/court-room/today", { signal }),
  /** Earlier hearings where you are the Lead Judge that you have not ended. */
  previous: (signal?: AbortSignal) => api.get<CourtRoomPrevious>("/court-room/previous", { signal }),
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
  /** Cross Exam: a witness, by one advocate (replaces a running one); gives the witness's link. */
  startCrossExam: (hearingId: string, body: CrossExamStart) =>
    api.post<CrossExam>(`/court-room/hearings/${encodeSegment(hearingId)}/cross-exam`, body),
  endCrossExam: (hearingId: string) =>
    api.post<CrossExam | null>(`/court-room/hearings/${encodeSegment(hearingId)}/cross-exam/end`, {}),
  hearing: (hearingId: string, signal?: AbortSignal) =>
    api.get<CourtRoomHearing>(`/court-room/hearings/${encodeSegment(hearingId)}`, { signal }),
};
