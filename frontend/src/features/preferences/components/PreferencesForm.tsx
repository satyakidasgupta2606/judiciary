import { SegmentedButton } from "@/shared/components/SegmentedButton";
import { SelectField } from "@/shared/components/SelectField";
import { useMeta } from "@/shared/hooks/useMeta";
import { usePreferences } from "../hooks";
import type { ThemePreference } from "../preferencesContext";

const THEME_OPTIONS = [
  { value: "system" as const, label: "System", icon: "brightnessAuto" as const },
  { value: "light" as const, label: "Light", icon: "lightMode" as const },
  { value: "dark" as const, label: "Dark", icon: "darkMode" as const },
];

export function PreferencesForm() {
  const meta = useMeta();
  const { modelId, setModelId, thinkingLevels, thinkingLevel, setThinkingLevel, theme, setTheme } =
    usePreferences();
  const models = meta.data?.models ?? [];
  const hasUnavailableModel = models.some((model) => !model.is_available);

  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label="LLM model"
        value={modelId ?? ""}
        onChange={(event) => setModelId(event.target.value)}
        disabled={!meta.data}
        supportingText={
          hasUnavailableModel
            ? "Used by Ask the Assistant and Analyze Judgement. Models marked 'not configured' have no API key on the server."
            : "Used by Ask the Assistant and Analyze Judgement."
        }
      >
        {models.map((model) => (
          <option key={model.id} value={model.id} disabled={!model.is_available}>
            {model.label}
            {model.is_available ? "" : " (not configured)"}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Thinking"
        value={thinkingLevel ?? ""}
        disabled={!thinkingLevels.length}
        onChange={(event) => setThinkingLevel(event.target.value || null)}
        supportingText={
          thinkingLevels.length
            ? "How much the model reasons before answering. More is slower and uses more tokens."
            : "This model has no thinking levels; it uses its own default."
        }
      >
        <option value="">Model default</option>
        {thinkingLevels.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
      </SelectField>
      <div className="flex flex-col gap-2">
        <p className="text-body-medium text-on-surface-variant">Theme</p>
        <SegmentedButton<ThemePreference>
          label="Theme"
          value={theme}
          options={THEME_OPTIONS}
          onChange={setTheme}
        />
      </div>
    </div>
  );
}
