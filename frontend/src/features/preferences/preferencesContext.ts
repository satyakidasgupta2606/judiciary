import { createContext } from "react";

export type ThemePreference = "system" | "light" | "dark";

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
  /** The longest answer one call may write ("Max Token"). */
  maxOutputTokens: number;
  setMaxOutputTokens: (tokens: number) => void;
  /** Chunking settings (Documents): characters per chunk when a document is embedded. */
  chunkSizeChars: number;
  setChunkSizeChars: (chars: number) => void;
  /** Characters neighbouring chunks share; always below the chunk size. */
  chunkOverlapChars: number;
  setChunkOverlapChars: (chars: number) => void;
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
  maxOutputTokens: 2048,
  setMaxOutputTokens: () => undefined,
  chunkSizeChars: 2000,
  setChunkSizeChars: () => undefined,
  chunkOverlapChars: 350,
  setChunkOverlapChars: () => undefined,
  theme: "system",
  setTheme: () => undefined,
});
