import { api, encodeSegment } from "@/shared/lib/api";
import type { Witness, WitnessCreate } from "./types";

const base = (caseId: string) => `/cases/${encodeSegment(caseId)}/witnesses`;

export const witnessesApi = {
  list: (caseId: string, signal?: AbortSignal) => api.get<Witness[]>(base(caseId), { signal }),
  add: (caseId: string, body: WitnessCreate) => api.post<Witness>(base(caseId), body),
  update: (caseId: string, witnessId: string, body: WitnessCreate) =>
    api.put<Witness>(`${base(caseId)}/${encodeSegment(witnessId)}`, body),
  delete: (caseId: string, witnessId: string) => api.delete(`${base(caseId)}/${encodeSegment(witnessId)}`),
};
