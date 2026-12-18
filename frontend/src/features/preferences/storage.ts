/** UI preferences only (never tokens or personal data): safe in localStorage. */
const MODEL_KEY = "judiciary.model_id";
const THEME_KEY = "judiciary.theme";
const THINKING_KEY = "judiciary.thinking_levels"; // { [model id]: level name }
const CHUNK_COUNT_KEY = "judiciary.chunk_count";
const RERANK_MODEL_KEY = "judiciary.rerank_model_id"; // "" = similarity order
const MAX_OUTPUT_TOKENS_KEY = "judiciary.max_output_tokens"; // Ask AI
// Kept apart from Ask AI's: each page's Max Token is its own.
const ANALYSIS_MAX_OUTPUT_TOKENS_KEY = "judiciary.analysis_max_output_tokens"; // Analyze Judgement
const SEARCH_TYPE_KEY = "judiciary.search_type"; // "similarity" | "mmr"
const MATERIAL_MODE_KEY = "judiciary.material_mode"; // "auto" | "search" | "summaries" | "documents"
const DOCUMENT_SOURCE_KEY = "judiciary.document_source"; // "cleaned" | "summaries"
const MMR_VARIETY_KEY = "judiciary.mmr_variety"; // percent
// "v2": chunk settings saved before the defaults became 2,000 / 350 are set aside, so every
// browser starts from the new defaults once; choices made after that are kept.
const CHUNK_SIZE_KEY = "judiciary.chunk_size_chars.v2";
const CHUNK_OVERLAP_KEY = "judiciary.chunk_overlap_chars.v2";
const READ_MODEL_KEY = "judiciary.read_model_id"; // a Read Pages model id
const SUMMARY_THINKING_KEY = "judiciary.summary_thinking_level"; // a level name, e.g. "Medium"

function readValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage disabled: preferences last for this page only
  }
}

function writeValue(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
}

function readNumber(key: string): number | null {
  const value = Number(readValue(key) ?? Number.NaN);
  return Number.isFinite(value) ? value : null;
}

function readThinkingLevels(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(readValue(THINKING_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const preferenceStorage = {
  readThinkingLevels,
  writeThinkingLevels: (levels: Record<string, string>) => writeValue(THINKING_KEY, JSON.stringify(levels)),
  readModelId: () => readValue(MODEL_KEY),
  readReadModelId: () => readValue(READ_MODEL_KEY),
  writeReadModelId: (id: string) => writeValue(READ_MODEL_KEY, id),
  readSummaryThinkingLevel: () => readValue(SUMMARY_THINKING_KEY),
  writeSummaryThinkingLevel: (level: string) => writeValue(SUMMARY_THINKING_KEY, level),
  writeModelId: (id: string) => writeValue(MODEL_KEY, id),
  readChunkCount: () => readNumber(CHUNK_COUNT_KEY),
  writeChunkCount: (count: number) => writeValue(CHUNK_COUNT_KEY, String(count)),
  readRerankModelId: () => readValue(RERANK_MODEL_KEY),
  writeRerankModelId: (id: string | null) => writeValue(RERANK_MODEL_KEY, id ?? ""),
  readMaxOutputTokens: () => readNumber(MAX_OUTPUT_TOKENS_KEY),
  writeMaxOutputTokens: (tokens: number) => writeValue(MAX_OUTPUT_TOKENS_KEY, String(tokens)),
  readAnalysisMaxOutputTokens: () => readNumber(ANALYSIS_MAX_OUTPUT_TOKENS_KEY),
  writeAnalysisMaxOutputTokens: (tokens: number) =>
    writeValue(ANALYSIS_MAX_OUTPUT_TOKENS_KEY, String(tokens)),
  readMaterialMode: () => readValue(MATERIAL_MODE_KEY),
  writeMaterialMode: (mode: string) => writeValue(MATERIAL_MODE_KEY, mode),
  readDocumentSource: () => readValue(DOCUMENT_SOURCE_KEY),
  writeDocumentSource: (source: string) => writeValue(DOCUMENT_SOURCE_KEY, source),
  readSearchType: () => readValue(SEARCH_TYPE_KEY),
  writeSearchType: (type: string) => writeValue(SEARCH_TYPE_KEY, type),
  readMmrVariety: () => readNumber(MMR_VARIETY_KEY),
  writeMmrVariety: (percent: number) => writeValue(MMR_VARIETY_KEY, String(percent)),
  readChunkSize: () => readNumber(CHUNK_SIZE_KEY),
  writeChunkSize: (chars: number) => writeValue(CHUNK_SIZE_KEY, String(chars)),
  readChunkOverlap: () => readNumber(CHUNK_OVERLAP_KEY),
  writeChunkOverlap: (chars: number) => writeValue(CHUNK_OVERLAP_KEY, String(chars)),
  readTheme: () => readValue(THEME_KEY),
  writeTheme: (theme: string) => writeValue(THEME_KEY, theme),
};
