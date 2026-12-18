import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMeta } from "@/shared/hooks/useMeta";
import {
  PreferencesContext,
  type Preferences,
  type DocumentSource,
  type MaterialMode,
  type SearchType,
  type ThemePreference,
} from "../preferencesContext";
import { preferenceStorage } from "../storage";

// The server's default for summaries (config.BACKGROUND_THINKING_LEVEL): least thinking, most room to write.
const SUMMARY_THINKING_DEFAULT = "Low";
const THEMES: ThemePreference[] = ["system", "light", "dark"];
const SEARCH_TYPES: SearchType[] = ["similarity", "mmr"];
const MATERIAL_MODES: MaterialMode[] = ["auto", "search", "summaries", "documents"]; // a stored "all" (dropped) -> auto

function readMaterialMode(): MaterialMode {
  const stored = preferenceStorage.readMaterialMode();
  return MATERIAL_MODES.find((mode) => mode === stored) ?? "auto";
}

/** A stored number if it is still inside the server's range, else the range's default. */
function resolveInRange(
  stored: number | null,
  range: { min: number; max: number; default: number } | undefined,
) {
  if (!range) return stored ?? 0;
  return stored !== null && stored >= range.min && stored <= range.max ? stored : range.default;
}

function readSearchType(): SearchType {
  const stored = preferenceStorage.readSearchType();
  return SEARCH_TYPES.find((type) => type === stored) ?? "similarity";
}

function readTheme(): ThemePreference {
  const stored = preferenceStorage.readTheme();
  return THEMES.find((theme) => theme === stored) ?? "system";
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const meta = useMeta();
  const [chosenModelId, setChosenModelId] = useState<string | null>(preferenceStorage.readModelId);
  const [theme, setThemeState] = useState<ThemePreference>(readTheme);
  const [chunkCount, setChunkCountState] = useState<number | null>(preferenceStorage.readChunkCount);
  const [rerankModelId, setRerankModelIdState] = useState<string | null>(preferenceStorage.readRerankModelId);
  const [readModelId, setReadModelIdState] = useState<string | null>(preferenceStorage.readReadModelId);
  const [summaryThinking, setSummaryThinkingState] = useState<string | null>(
    preferenceStorage.readSummaryThinkingLevel,
  );
  const [materialMode, setMaterialModeState] = useState<MaterialMode>(readMaterialMode);
  const [documentSource, setDocumentSourceState] = useState<DocumentSource>(() =>
    preferenceStorage.readDocumentSource() === "summaries" ? "summaries" : "cleaned",
  );
  const [searchType, setSearchTypeState] = useState<SearchType>(readSearchType);
  const [mmrVariety, setMmrVarietyState] = useState<number | null>(preferenceStorage.readMmrVariety);
  const [maxOutputTokens, setMaxOutputTokensState] = useState<number | null>(
    preferenceStorage.readMaxOutputTokens,
  );
  const [analysisMaxOutputTokens, setAnalysisMaxOutputTokensState] = useState<number | null>(
    preferenceStorage.readAnalysisMaxOutputTokens,
  );
  const [chunkSizeChars, setChunkSizeState] = useState<number | null>(preferenceStorage.readChunkSize);
  const [chunkOverlapChars, setChunkOverlapState] = useState<number | null>(
    preferenceStorage.readChunkOverlap,
  );
  // One choice per model, since each model has its own levels.
  const [thinkingByModel, setThinkingByModel] = useState<Record<string, string>>(
    preferenceStorage.readThinkingLevels,
  );

  // Dark theme is a scheme switch on <html> (§3.10.7); "system" follows prefers-color-scheme in CSS.
  useEffect(() => {
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const value = useMemo<Preferences>(() => {
    const models = meta.data?.models ?? [];
    const model =
      models.find((option) => option.id === chosenModelId && option.is_available) ??
      models.find((option) => option.id === meta.data?.default_model_id);
    const thinkingLevels = model?.thinking_levels ?? [];
    const chosenLevel = model ? thinkingByModel[model.id] : undefined;
    // A Rank model that was removed, switched off or lost its key falls back to similarity order.
    const rerankModel = meta.data?.rerank_models.find(
      (option) => option.id === rerankModelId && option.is_available,
    );
    const chunkSize = resolveInRange(chunkSizeChars, meta.data?.chunk_size_chars);
    // Read pages with: the chosen model while it is enabled, else the first one.
    const readModels = (meta.data?.read_pages_models ?? []).filter((option) => option.is_available);
    const readModel = readModels.find((option) => option.id === readModelId) ?? readModels[0];
    // Thinking for summary: the chosen level if this model has it, else Low, else its first level.
    const lowerLevels = thinkingLevels.map((level) => level.toLowerCase());
    const pickLevel = (name: string | null) =>
      name && lowerLevels.includes(name.toLowerCase())
        ? thinkingLevels[lowerLevels.indexOf(name.toLowerCase())]
        : null;
    const summaryThinkingLevel =
      pickLevel(summaryThinking) ?? pickLevel(SUMMARY_THINKING_DEFAULT) ?? thinkingLevels[0] ?? null;
    return {
      summaryThinkingLevel,
      setSummaryThinkingLevel: (level: string) => {
        setSummaryThinkingState(level);
        preferenceStorage.writeSummaryThinkingLevel(level);
      },
      chunkSizeChars: chunkSize,
      setChunkSizeChars: (chars: number) => {
        setChunkSizeState(chars);
        preferenceStorage.writeChunkSize(chars);
      },
      // The overlap must stay below the size: lowering the size pulls it down with it.
      chunkOverlapChars: Math.min(
        resolveInRange(chunkOverlapChars, meta.data?.chunk_overlap_chars),
        chunkSize - 1,
      ),
      setChunkOverlapChars: (chars: number) => {
        setChunkOverlapState(chars);
        preferenceStorage.writeChunkOverlap(chars);
      },
      chunkCount: resolveInRange(chunkCount, meta.data?.chunk_count),
      setChunkCount: (count: number) => {
        setChunkCountState(count);
        preferenceStorage.writeChunkCount(count);
      },
      readModelId: readModel?.id ?? null,
      setReadModelId: (id: string) => {
        setReadModelIdState(id);
        preferenceStorage.writeReadModelId(id);
      },
      rerankModelId: rerankModel?.id ?? null,
      setRerankModelId: (id: string | null) => {
        setRerankModelIdState(id);
        preferenceStorage.writeRerankModelId(id);
      },
      materialMode,
      setMaterialMode: (mode: MaterialMode) => {
        setMaterialModeState(mode);
        preferenceStorage.writeMaterialMode(mode);
      },
      documentSource,
      setDocumentSource: (source: DocumentSource) => {
        setDocumentSourceState(source);
        preferenceStorage.writeDocumentSource(source);
      },
      searchType,
      setSearchType: (type: SearchType) => {
        setSearchTypeState(type);
        preferenceStorage.writeSearchType(type);
      },
      mmrVariety: resolveInRange(mmrVariety, meta.data?.mmr_variety),
      setMmrVariety: (percent: number) => {
        setMmrVarietyState(percent);
        preferenceStorage.writeMmrVariety(percent);
      },
      maxOutputTokens: resolveInRange(maxOutputTokens, meta.data?.max_output_tokens),
      setMaxOutputTokens: (tokens: number) => {
        setMaxOutputTokensState(tokens);
        preferenceStorage.writeMaxOutputTokens(tokens);
      },
      analysisMaxOutputTokens: resolveInRange(analysisMaxOutputTokens, meta.data?.max_output_tokens),
      setAnalysisMaxOutputTokens: (tokens: number) => {
        setAnalysisMaxOutputTokensState(tokens);
        preferenceStorage.writeAnalysisMaxOutputTokens(tokens);
      },
      modelId: model?.id ?? null,
      modelLabel: model?.label ?? "",
      thinkingLevels,
      // A level an admin has since removed falls back to the model's own default.
      thinkingLevel: chosenLevel && thinkingLevels.includes(chosenLevel) ? chosenLevel : null,
      setThinkingLevel: (level: string | null) => {
        if (!model) return;
        const next = Object.fromEntries(Object.entries(thinkingByModel).filter(([id]) => id !== model.id));
        if (level) next[model.id] = level;
        setThinkingByModel(next);
        preferenceStorage.writeThinkingLevels(next);
      },
      setModelId: (id: string) => {
        setChosenModelId(id);
        preferenceStorage.writeModelId(id);
      },
      theme,
      setTheme: (next: ThemePreference) => {
        setThemeState(next);
        preferenceStorage.writeTheme(next);
      },
    };
  }, [
    chosenModelId,
    chunkCount,
    chunkOverlapChars,
    chunkSizeChars,
    maxOutputTokens,
    analysisMaxOutputTokens,
    materialMode,
    documentSource,
    meta.data,
    mmrVariety,
    readModelId,
    rerankModelId,
    searchType,
    summaryThinking,
    theme,
    thinkingByModel,
  ]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
