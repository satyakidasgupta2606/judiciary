import { api, encodeSegment } from "@/shared/lib/api";
import type { Judge, JudgeCreate } from "./types";

export const judgesApi = {
  list: (signal?: AbortSignal) => api.get<Judge[]>("/judges", { signal }),
  add: (body: JudgeCreate) => api.post<Judge>("/judges", body),
  update: (judgeId: string, body: JudgeCreate) => api.put<Judge>(`/judges/${encodeSegment(judgeId)}`, body),
  delete: (judgeId: string) => api.delete(`/judges/${encodeSegment(judgeId)}`),
};
