import type { components } from "@/shared/api/schema";
import { api, encodeSegment, sendRequest } from "@/shared/lib/api";
import { toApiError } from "@/shared/lib/apiError";

export type WitnessView = components["schemas"]["WitnessView"];

const base = (token: string) => `/witness/${encodeSegment(token)}`;

/** The witness's page: opened from the link the Lead Judge gives them (no sign-in). */
export const witnessLinkApi = {
  view: (token: string, signal?: AbortSignal) => api.get<WitnessView>(base(token), { signal }),
  /** The witness's own answer, typed or dictated (never written by AI). */
  answer: (token: string, body: { id: string; text: string }) =>
    api.post<WitnessView>(`${base(token)}/answers`, body),
  events: async (token: string, signal: AbortSignal) => {
    const response = await sendRequest(
      "GET",
      `${base(token)}/events`,
      {},
      {
        signal,
        timeoutMs: null,
        accept: "text/event-stream",
      },
    );
    if (!response.ok || !response.body) throw await toApiError(response);
    return response.body;
  },
};

export const witnessLinkKeys = { view: (token: string) => ["witness-link", token] as const };
