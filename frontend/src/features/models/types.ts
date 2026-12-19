import type { components } from "@/shared/api/schema";

export type ModelDetail = components["schemas"]["ModelDetailRead"];
export type ModelCreate = components["schemas"]["ModelCreate"];
export type ModelUpdate = components["schemas"]["ModelUpdate"];
export type PriceRate = components["schemas"]["PriceRateRead"];
export type ThinkingLevelsUpdate = components["schemas"]["ThinkingLevelsUpdate"];
export type ModelTypeName = ModelDetail["model_type"];
export type Billing = ModelDetail["billing"];
export type SearchPriceRate = components["schemas"]["SearchPriceRateRead"];

export const BILLING_LABELS: Record<Billing, string> = {
  per_token: "Per token (e.g. Gemini grading the passages)",
  per_search: "Per search (e.g. Cohere Rerank — $2 per 1,000 searches)",
};

export const MODEL_TYPE_LABELS: Record<ModelTypeName, string> = {
  chat: "Model",
  embed: "Embed",
  rerank: "Rank",
  transcribe: "Transcribe",
  live_transcribe: "Live Transcribe",
  read_pages: "Read Pages",
  live_voice: "Live Voice",
};
