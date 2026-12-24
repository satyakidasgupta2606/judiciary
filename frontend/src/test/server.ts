import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { Meta } from "@/shared/api/types";

export const API = "http://localhost/api/v1";

export const META: Meta = {
  court_proceedings_category: "court-proceedings",
  judgement_category: "judgement",
  courts: ["Supreme Court", "High Court", "District Court"],
  causelist_types: ["Miscellaneous", "Regular", "Single Judge", "Chamber", "Review/Curative"],
  hearing_duration_minutes: { min: 5, max: 480, default: 30 },
  short_case_name_max_chars: 15,
  models: [
    {
      id: "gemini-2.5-flash-lite",
      label: "Gemini 2.5 Flash Lite",
      provider: "google_genai",
      is_available: true,
      missing_setting: null,
      thinking_levels: ["Off", "Low", "Medium", "High"],
    },
  ],
  default_model_id: "gemini-2.5-flash-lite",
  rerank_models: [
    {
      id: "cohere-rerank-3.5",
      label: "Cohere Rerank 3.5",
      provider: "cohere",
      is_available: false,
      missing_setting: "COHERE_API_KEY",
      thinking_levels: [],
    },
    {
      id: "gemini-2.5-flash-lite-rank",
      label: "Gemini 2.5 Flash Lite",
      provider: "google_genai",
      is_available: true,
      missing_setting: null,
      thinking_levels: [],
    },
  ],
  read_pages_models: [
    {
      id: "gemini-3.5-flash-lite-read",
      label: "Gemini 3.5 Flash Lite",
      provider: "google_genai",
      is_available: true,
      missing_setting: null,
      thinking_levels: [],
    },
  ],
  chunk_count: { min: 4, max: 200, default: 8 },
  mmr_variety: { min: 0, max: 100, default: 50 },
  chunk_size_chars: { min: 50, max: 6000, default: 2000 },
  chunk_overlap_chars: { min: 0, max: 2000, default: 350 },
  max_output_tokens: { min: 1000, max: 20000, default: 2048 },
  upload_max_bytes: 52428800,
  analysis_passage_count: 24,
  filed_by_categories: ["writ-petition", "affidavit"],
  audio_max_bytes: 26214400,
  transcribe_model_label: null,
  live_voices: [
    { name: "Charon", character: "Informative" },
    { name: "Puck", character: "Upbeat" },
  ],
};

export const server = setupServer(
  http.get(`${API}/meta`, () => HttpResponse.json(META)),
  // The bench's questions: none, unless a test says otherwise.
  http.get(`${API}/join/:token/bench`, () => HttpResponse.json({ items: [], ended_at: null })),
  http.get(`${API}/join/:token/brief`, () => HttpResponse.json({ text: "", updated_at: null })),
  http.get(`${API}/join/:token/human-points`, () => HttpResponse.json({ text: "", updated_at: null })),
);
