import { api, encodeSegment } from "@/shared/lib/api";
import { fetchBlob } from "@/shared/lib/download";
import type { Lawyer, LawyerCreate } from "./types";

export const lawyersApi = {
  list: (signal?: AbortSignal) => api.get<Lawyer[]>("/lawyers", { signal }),
  add: (body: LawyerCreate) => api.post<Lawyer>("/lawyers", body),
  update: (lawyerId: string, body: LawyerCreate) =>
    api.put<Lawyer>(`/lawyers/${encodeSegment(lawyerId)}`, body),
  delete: (lawyerId: string) => api.delete(`/lawyers/${encodeSegment(lawyerId)}`),
  /** The photo shown for the AI advocate while it speaks for them in a hearing. */
  photo: (lawyerId: string, signal?: AbortSignal) =>
    fetchBlob(`/lawyers/${encodeSegment(lawyerId)}/photo`, signal),
  setPhoto: (lawyerId: string, photo: File) => {
    const form = new FormData();
    form.append("photo", photo);
    return api.putForm<Lawyer>(`/lawyers/${encodeSegment(lawyerId)}/photo`, form);
  },
  deletePhoto: (lawyerId: string) => api.delete<Lawyer>(`/lawyers/${encodeSegment(lawyerId)}/photo`),
};
