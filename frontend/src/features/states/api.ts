import { api, encodeSegment } from "@/shared/lib/api";
import type { State } from "./types";

export const statesApi = {
  list: (signal?: AbortSignal) => api.get<State[]>("/states", { signal }),
  add: (name: string) => api.post<State>("/states", { name }),
  delete: (stateId: string) => api.delete(`/states/${encodeSegment(stateId)}`),
};
