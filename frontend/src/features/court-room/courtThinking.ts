import { useState } from "react";

const THINKING_KEY = "judiciary.court_thinking"; // the Court Room AI's thinking level: a UI preference
const DEFAULT_ID = ""; // the model's own default: no thinking setting is sent

export const MODEL_DEFAULT_LABEL = "Default"; // the model's own default

function readStored(): string {
  try {
    return localStorage.getItem(THINKING_KEY) ?? DEFAULT_ID;
  } catch {
    return DEFAULT_ID; // storage disabled
  }
}

/** Thinking ▾ beside Argue with ▾ / Ask with ▾: the chosen model's own levels, plus its default.
 *  One choice per browser, kept by name ("Medium"), so it carries over to any model that has
 *  that level; for one that doesn't (or doesn't think), the model's default is used. */
export function useCourtThinking(model: { thinking_levels?: string[] } | undefined) {
  const [chosen, setChosen] = useState<string>(readStored);
  const levels = model?.thinking_levels ?? [];
  const level = levels.find((name) => name.toLowerCase() === chosen.toLowerCase()) ?? null;
  const options = [
    { id: DEFAULT_ID, label: MODEL_DEFAULT_LABEL },
    ...levels.map((name) => ({ id: name, label: name })),
  ];
  const choose = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(THINKING_KEY, id);
    } catch {
      /* storage disabled */
    }
  };
  return { hasLevels: levels.length > 0, options, value: level ?? DEFAULT_ID, level, choose };
}
