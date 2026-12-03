import { api, encodeSegment } from "@/shared/lib/api";
import type { ModelCreate, ModelDetail, ModelUpdate, ThinkingLevelsUpdate } from "./types";

export const modelsApi = {
  list: (signal?: AbortSignal) => api.get<ModelDetail[]>("/models", { signal }),
  create: (body: ModelCreate) => api.post<ModelDetail>("/models", body),
  update: (modelId: string, body: ModelUpdate) =>
    api.put<ModelDetail>(`/models/${encodeSegment(modelId)}`, body),
  delete: (modelId: string) => api.delete(`/models/${encodeSegment(modelId)}`),
  updateThinkingLevels: (modelId: string, body: ThinkingLevelsUpdate) =>
    api.put<ModelDetail>(`/models/${encodeSegment(modelId)}/thinking-levels`, body),
};
