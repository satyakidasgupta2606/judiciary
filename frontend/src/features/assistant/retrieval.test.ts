import { describe, expect, it } from "vitest";
import { describeRetrieval } from "./retrieval";

const SEARCHED = {
  material_mode: "search",
  material_sent: "search",
  material_chars: 90_000,
  sent_chars: null,
  summary_count: null,
  document_source: null,
  document_count: null,
  group_count: null,
  input_tokens: null,
  cached_tokens: null,
};
const SENT_ALL = {
  material_mode: "auto",
  material_sent: "all",
  chunk_count: null,
  search_type: null,
  mmr_variety: null,
  rerank_model_id: null,
  rerank_model_label: null,
  searched_count: null,
  rerank_pool_count: null,
  summary_count: null,
  document_source: null,
  document_count: null,
  group_count: null,
  input_tokens: null,
  cached_tokens: null,
};

describe("describeRetrieval", () => {
  it("says when everything was sent, and when it was cut", () => {
    expect(describeRetrieval({ ...SENT_ALL, material_chars: 24_274, sent_chars: 24_274 })).toBe(
      "Sent everything, chosen automatically: 24,274 characters",
    );
    expect(
      describeRetrieval({ ...SENT_ALL, material_mode: "all", material_chars: 90_000, sent_chars: 60_000 }),
    ).toBe("Sent everything: 60,000 of 90,000 characters (the rest cut)");
    expect(
      describeRetrieval({
        ...SEARCHED,
        material_mode: "auto",
        chunk_count: 8,
        search_type: "similarity",
        mmr_variety: null,
        rerank_model_id: null,
        rerank_model_label: null,
        searched_count: 8,
        rerank_pool_count: null,
      }),
    ).toBe("Searched, chosen automatically · 8 chunks · Similarity · No re-ranking · 8 searched");
  });

  it("names N, the search, the ranker and the pool sizes", () => {
    expect(
      describeRetrieval({
        ...SEARCHED,
        chunk_count: 8,
        search_type: "mmr",
        mmr_variety: 60,
        rerank_model_id: null,
        rerank_model_label: null,
        searched_count: 32,
        rerank_pool_count: null,
      }),
    ).toBe("8 chunks · MMR, variety 60% · No re-ranking · 32 searched");
    expect(
      describeRetrieval({
        ...SEARCHED,
        chunk_count: 12,
        search_type: "similarity",
        mmr_variety: null,
        rerank_model_id: "cohere-rerank-3.5",
        rerank_model_label: "Cohere Rerank 3.5",
        searched_count: 36,
        rerank_pool_count: 36,
      }),
    ).toBe("12 chunks · Similarity · Cohere Rerank 3.5 (best of 36) · 36 searched");
  });

  it("says when only the saved summaries were searched", () => {
    expect(
      describeRetrieval({
        ...SEARCHED,
        material_mode: "summaries",
        material_sent: "summaries",
        summary_count: 12,
        document_source: null,
        document_count: null,
        group_count: null,
        input_tokens: null,
        cached_tokens: null,
        chunk_count: 20,
        search_type: "mmr",
        mmr_variety: 50,
        rerank_model_id: null,
        rerank_model_label: null,
        searched_count: 80,
        rerank_pool_count: null,
      }),
    ).toBe("Searched 12 saved summaries · 20 chunks · MMR, variety 50% · No re-ranking · 80 searched");
  });

  it("describes an answer read from whole documents, with what the provider cached", () => {
    expect(
      describeRetrieval({
        ...SENT_ALL,
        material_chars: 3_484_903,
        material_mode: "documents",
        material_sent: "documents",
        document_source: "cleaned",
        document_count: 78,
        group_count: 35,
        sent_chars: 3_484_903,
        input_tokens: 900_000,
        cached_tokens: 600_000,
      }),
    ).toBe(
      "Read whole: 78 cleaned documents, 34,84,903 characters in 35 groups · 6,00,000 of 9,00,000 input tokens cached",
    );
  });
});
