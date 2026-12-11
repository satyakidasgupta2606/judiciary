import { api, encodeSegment, sendRequest } from "@/shared/lib/api";
import { toApiError } from "@/shared/lib/apiError";
import { saveFile } from "@/shared/lib/download";
import type { Material, TurnCreate, TurnPage, TurnPassages, TurnPrompt } from "./types";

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
  /** How much text the chosen folders hold, and what Automatic will do with it. */
  material: (caseId: string, categories: string[], signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const category of categories) params.append("categories", category);
    return api.get<Material>(`${turnsPath(caseId)}/material?${params.toString()}`, { signal });
  },
  /** The prompt sent to the model for one answer (kept for answers asked since prompts were saved). */
  getPrompt: (caseId: string, turnId: string, signal?: AbortSignal) =>
    api.get<TurnPrompt>(`${turnsPath(caseId)}/${encodeSegment(turnId)}/prompt`, { signal }),
  /** Every passage the search found for one answer, with its scores (answers from Dec 8, 2026). */
  getPassages: (caseId: string, turnId: string, signal?: AbortSignal) =>
    api.get<TurnPassages>(`${turnsPath(caseId)}/${encodeSegment(turnId)}/passages`, { signal }),
  delete: (caseId: string, turnId: string) => api.delete(`${turnsPath(caseId)}/${encodeSegment(turnId)}`),
  downloadPdf: (caseId: string, turnId: string) =>
    saveFile(`${turnsPath(caseId)}/${encodeSegment(turnId)}/pdf`, "question.pdf"),
};
