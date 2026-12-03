import { api, encodeSegment, sendRequest } from "@/shared/lib/api";
import { toApiError } from "@/shared/lib/apiError";
import { saveFile } from "@/shared/lib/download";
import type { TurnCreate, TurnPage } from "./types";

const PAGE_SIZE = 20;
const turnsPath = (caseId: string) => `/cases/${encodeSegment(caseId)}/turns`;

export const turnsApi = {
  list: (caseId: string, cursor: string | null, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (cursor) params.set("cursor", cursor);
    return api.get<TurnPage>(`${turnsPath(caseId)}?${params.toString()}`, { signal });
  },
  /** Opens the answer stream. No timeout: the server sends heartbeats; Stop aborts `signal`. */
  stream: async (caseId: string, body: TurnCreate, signal: AbortSignal) => {
    const response = await sendRequest(
      "POST",
      `${turnsPath(caseId)}/stream`,
      { json: body },
      { signal, timeoutMs: null, accept: "text/event-stream" },
    );
    if (!response.ok || !response.body) throw await toApiError(response); // envelope; do not start reading
    return response.body;
  },
  delete: (caseId: string, turnId: string) => api.delete(`${turnsPath(caseId)}/${encodeSegment(turnId)}`),
  deleteAll: (caseId: string) => api.delete(turnsPath(caseId)),
  downloadPdf: (caseId: string, turnId: string) =>
    saveFile(`${turnsPath(caseId)}/${encodeSegment(turnId)}/pdf`, "question.pdf"),
};
