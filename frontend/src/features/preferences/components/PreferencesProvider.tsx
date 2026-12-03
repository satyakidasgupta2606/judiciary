import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMeta } from "@/shared/hooks/useMeta";
import { PreferencesContext, type Preferences, type ThemePreference } from "../preferencesContext";
import { preferenceStorage } from "../storage";

const THEMES: ThemePreference[] = ["system", "light", "dark"];

/** A stored number if it is still inside the server's range, else the range's default. */
function resolveInRange(
  stored: number | null,
  range: { min: number; max: number; default: number } | undefined,
) {
  if (!range) return stored ?? 0;
  return stored !== null && stored >= range.min && stored <= range.max ? stored : range.default;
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
  const [maxOutputTokens, setMaxOutputTokensState] = useState<number | null>(
    preferenceStorage.readMaxOutputTokens,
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
    return {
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
      rerankModelId: rerankModel?.id ?? null,
      setRerankModelId: (id: string | null) => {
        setRerankModelIdState(id);
        preferenceStorage.writeRerankModelId(id);
      },
      maxOutputTokens: resolveInRange(maxOutputTokens, meta.data?.max_output_tokens),
      setMaxOutputTokens: (tokens: number) => {
        setMaxOutputTokensState(tokens);
        preferenceStorage.writeMaxOutputTokens(tokens);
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
    meta.data,
    rerankModelId,
    theme,
    thinkingByModel,
  ]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
