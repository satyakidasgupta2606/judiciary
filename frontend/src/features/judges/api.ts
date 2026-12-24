import { api, encodeSegment } from "@/shared/lib/api";
import { fetchBlob } from "@/shared/lib/download";
import type { Judge, JudgeCreate } from "./types";

export const judgesApi = {
  list: (signal?: AbortSignal) => api.get<Judge[]>("/judges", { signal }),
  add: (body: JudgeCreate) => api.post<Judge>("/judges", body),
  update: (judgeId: string, body: JudgeCreate) => api.put<Judge>(`/judges/${encodeSegment(judgeId)}`, body),
  delete: (judgeId: string) => api.delete(`/judges/${encodeSegment(judgeId)}`),
  /** The judge's photo (optional; Master -> Judges). */
  photo: (judgeId: string, signal?: AbortSignal) =>
    fetchBlob(`/judges/${encodeSegment(judgeId)}/photo`, signal),
  setPhoto: (judgeId: string, photo: File) => {
    const form = new FormData();
    form.append("photo", photo);
    return api.putForm<Judge>(`/judges/${encodeSegment(judgeId)}/photo`, form);
  },
  deletePhoto: (judgeId: string) => api.delete<Judge>(`/judges/${encodeSegment(judgeId)}/photo`),
};
