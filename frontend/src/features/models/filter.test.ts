import { describe, expect, it } from "vitest";
import { filterModels } from "./filter";
import type { ModelDetail } from "./types";

const model = (label: string, providerModelId: string, modelType: "chat" | "embed") =>
  ({ id: label, label, provider_model_id: providerModelId, model_type: modelType }) as ModelDetail;

const MODELS = [
  model("Gemini 2.5 Flash Lite", "google_genai:gemini-2.5-flash-lite", "chat"),
  model("GPT-4.1", "openai:gpt-4.1", "chat"),
  model("Gemini Embedding", "google_genai:gemini-embedding-001", "embed"),
];

describe("filterModels", () => {
  it("matches the display name or the Model Id, ignoring case", () => {
    expect(filterModels(MODELS, "all", "GEMINI").map((item) => item.label)).toEqual([
      "Gemini 2.5 Flash Lite",
      "Gemini Embedding",
    ]);
    expect(filterModels(MODELS, "all", "openai:").map((item) => item.label)).toEqual(["GPT-4.1"]);
  });

  it("keeps only the chosen type when a type is selected", () => {
    expect(filterModels(MODELS, "embed", "").map((item) => item.label)).toEqual(["Gemini Embedding"]);
    expect(filterModels(MODELS, "chat", "embedding")).toEqual([]);
  });
});
