/** UI preferences only (never tokens or personal data): safe in localStorage. */
const MODEL_KEY = "judiciary.model_id";
const THEME_KEY = "judiciary.theme";
const THINKING_KEY = "judiciary.thinking_levels"; // { [model id]: level name }
const CHUNK_COUNT_KEY = "judiciary.chunk_count";
const RERANK_MODEL_KEY = "judiciary.rerank_model_id"; // "" = similarity order
const MAX_OUTPUT_TOKENS_KEY = "judiciary.max_output_tokens";
// "v2": chunk settings saved before the defaults became 2,000 / 350 are set aside, so every
// browser starts from the new defaults once; choices made after that are kept.
const CHUNK_SIZE_KEY = "judiciary.chunk_size_chars.v2";
const CHUNK_OVERLAP_KEY = "judiciary.chunk_overlap_chars.v2";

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
  writeModelId: (id: string) => writeValue(MODEL_KEY, id),
  readChunkCount: () => readNumber(CHUNK_COUNT_KEY),
  writeChunkCount: (count: number) => writeValue(CHUNK_COUNT_KEY, String(count)),
  readRerankModelId: () => readValue(RERANK_MODEL_KEY),
  writeRerankModelId: (id: string | null) => writeValue(RERANK_MODEL_KEY, id ?? ""),
  readMaxOutputTokens: () => readNumber(MAX_OUTPUT_TOKENS_KEY),
  writeMaxOutputTokens: (tokens: number) => writeValue(MAX_OUTPUT_TOKENS_KEY, String(tokens)),
  readChunkSize: () => readNumber(CHUNK_SIZE_KEY),
  writeChunkSize: (chars: number) => writeValue(CHUNK_SIZE_KEY, String(chars)),
  readChunkOverlap: () => readNumber(CHUNK_OVERLAP_KEY),
  writeChunkOverlap: (chars: number) => writeValue(CHUNK_OVERLAP_KEY, String(chars)),
  readTheme: () => readValue(THEME_KEY),
  writeTheme: (theme: string) => writeValue(THEME_KEY, theme),
};
