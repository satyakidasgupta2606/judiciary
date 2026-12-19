import { useSyncExternalStore } from "react";
import { useMeta } from "@/shared/hooks/useMeta";

const AI_MODEL_KEY = "judiciary.argue_model"; // the Court Room AI's model: a UI preference
const THINKING_KEY = "judiciary.court_thinking"; // its thinking level, by name ("": the model's default)

const listeners = new Set<() => void>();

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return ""; // storage disabled
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const MODEL_DEFAULT_LABEL = "Default"; // the model's own thinking default

/**
 * The model and thinking level of every AI action in a hearing (AI advocate, AI judge, AI
 * answers, reviews, drafts), chosen once under Retrieval settings and remembered in this
 * browser; every part of the page follows the same choice. The model: the one chosen if still
 * enabled, else the default. Thinking: kept by name, so it carries over to any model with that
 * level; for one without it (or a model that doesn't think), the model's default.
 */
export function useAiModel() {
  const meta = useMeta();
  const models = meta.data?.models ?? [];
  const chosen = useSyncExternalStore(subscribe, () => read(AI_MODEL_KEY));
  const chosenThinking = useSyncExternalStore(subscribe, () => read(THINKING_KEY));
  const modelId = models.some((model) => model.id === chosen) ? chosen : (meta.data?.default_model_id ?? "");
  const model = models.find((item) => item.id === modelId);
  const levels = model?.thinking_levels ?? [];
  const level = levels.find((name) => name.toLowerCase() === chosenThinking.toLowerCase()) ?? null;
  return {
    models,
    modelId,
    modelLabel: model?.label ?? "",
    choose: (id: string) => write(AI_MODEL_KEY, id),
    thinking: {
      hasLevels: levels.length > 0,
      levels,
      level,
      value: level ?? "",
      label: level ?? MODEL_DEFAULT_LABEL,
      choose: (name: string) => write(THINKING_KEY, name),
    },
  };
}
