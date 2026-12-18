import { useState } from "react";
import { useMeta } from "@/shared/hooks/useMeta";

const AI_MODEL_KEY = "judiciary.argue_model"; // the model the AI buttons use: a UI preference

function readStored(): string | null {
  try {
    return localStorage.getItem(AI_MODEL_KEY);
  } catch {
    return null; // storage disabled
  }
}

/** The chat model the Court Room's AI buttons use: the one last chosen in this browser if it is
 *  still enabled, else the default. */
export function useAiModel() {
  const meta = useMeta();
  const models = meta.data?.models ?? [];
  const [chosen, setChosen] = useState<string | null>(readStored);
  const modelId = models.some((model) => model.id === chosen)
    ? (chosen ?? "")
    : (meta.data?.default_model_id ?? "");
  const choose = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(AI_MODEL_KEY, id);
    } catch {
      /* storage disabled */
    }
  };
  return { models, modelId, choose };
}
