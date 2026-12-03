import { api, encodeSegment } from "@/shared/lib/api";
import type { Lawyer, LawyerCreate } from "./types";

export const lawyersApi = {
  list: (signal?: AbortSignal) => api.get<Lawyer[]>("/lawyers", { signal }),
  add: (body: LawyerCreate) => api.post<Lawyer>("/lawyers", body),
  update: (lawyerId: string, body: LawyerCreate) =>
    api.put<Lawyer>(`/lawyers/${encodeSegment(lawyerId)}`, body),
  delete: (lawyerId: string) => api.delete(`/lawyers/${encodeSegment(lawyerId)}`),
};
