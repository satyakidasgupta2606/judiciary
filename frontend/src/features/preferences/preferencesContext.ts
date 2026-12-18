import { createContext } from "react";

export type ThemePreference = "system" | "light" | "dark";
/** How Ask AI searches: the closest chunks, or MMR (close to the question but unlike each other). */
export type SearchType = "similarity" | "mmr";
/** Material sent with each Ask AI question: decide by size, always search, or always send it all. */
export type MaterialMode = "auto" | "search" | "summaries" | "documents";
/** "Send whole documents": each document's cleaned text, or its saved summary. */
export type DocumentSource = "cleaned" | "summaries";

export type Preferences = {
  modelId: string | null;
  modelLabel: string;
  setModelId: (id: string) => void;
  /** The current model's thinking levels (names, in order); empty: the model's own default. */
  thinkingLevels: string[];
  /** The chosen level for the current model, or null for the model's own default. */
  thinkingLevel: string | null;
  setThinkingLevel: (level: string | null) => void;
  /** Retrieval settings: passages sent with a question ("Chunks pulled per Query"). */
  chunkCount: number;
  setChunkCount: (count: number) => void;
  /** The Rank model that reorders passages, or null for similarity order. */
  rerankModelId: string | null;
  setRerankModelId: (id: string | null) => void;
  materialMode: MaterialMode;
  setMaterialMode: (mode: MaterialMode) => void;
  documentSource: DocumentSource;
  setDocumentSource: (source: DocumentSource) => void;
  searchType: SearchType;
  setSearchType: (type: SearchType) => void;
  /** MMR only: 0 = relevance only, 100 = as varied as possible. */
  mmrVariety: number;
  setMmrVariety: (percent: number) => void;
  /** The longest answer one call may write ("Max Token"). */
  maxOutputTokens: number;
  setMaxOutputTokens: (tokens: number) => void;
  /** Analyze Judgement's own Max Token (not shared with Ask AI). */
  analysisMaxOutputTokens: number;
  setAnalysisMaxOutputTokens: (tokens: number) => void;
  /** Chunking settings (Documents): characters per chunk when a document is embedded. */
  chunkSizeChars: number;
  setChunkSizeChars: (chars: number) => void;
  /** Characters neighbouring chunks share; always below the chunk size. */
  chunkOverlapChars: number;
  setChunkOverlapChars: (chars: number) => void;
  /** Chunking settings -> Read pages with: the Read Pages model the scanner icon cleans with;
   *  null when none is enabled (or until the models are known). */
  readModelId: string | null;
  setReadModelId: (id: string) => void;
  /** Chunking settings -> Thinking for summary: one of the current model's levels (Low, else its
   *  first, until one is chosen); null for a model that doesn't think. */
  summaryThinkingLevel: string | null;
  setSummaryThinkingLevel: (level: string) => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
};

export const PreferencesContext = createContext<Preferences>({
  modelId: null,
  modelLabel: "",
  setModelId: () => undefined,
  thinkingLevels: [],
  thinkingLevel: null,
  setThinkingLevel: () => undefined,
  chunkCount: 8,
  setChunkCount: () => undefined,
  rerankModelId: null,
  setRerankModelId: () => undefined,
  materialMode: "auto",
  setMaterialMode: () => undefined,
  documentSource: "cleaned",
  setDocumentSource: () => undefined,
  searchType: "similarity",
  setSearchType: () => undefined,
  mmrVariety: 50,
  setMmrVariety: () => undefined,
  maxOutputTokens: 2048,
  setMaxOutputTokens: () => undefined,
  analysisMaxOutputTokens: 2048,
  setAnalysisMaxOutputTokens: () => undefined,
  chunkSizeChars: 2000,
  setChunkSizeChars: () => undefined,
  chunkOverlapChars: 350,
  setChunkOverlapChars: () => undefined,
  readModelId: null,
  setReadModelId: () => undefined,
  summaryThinkingLevel: null,
  setSummaryThinkingLevel: () => undefined,
  theme: "system",
  setTheme: () => undefined,
});
