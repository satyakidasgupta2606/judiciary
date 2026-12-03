import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { cn } from "@/shared/lib/cn";
import { useMe, useUpdateSettings } from "../hooks";
import type { ThinkingLevel } from "../types";

const LEVELS: { value: ThinkingLevel; label: string; description: string }[] = [
  { value: "off", label: "Off", description: "Answers straight away. Fastest and cheapest." },
  { value: "low", label: "Low", description: "A little reasoning first. Good for most questions." },
  {
    value: "medium",
    label: "Medium",
    description: "More reasoning for drafting orders and comparing documents.",
  },
  { value: "high", label: "High", description: "The most reasoning: slowest and uses the most tokens." },
];

/** Per-user thinking level: applies to reasoning models in Ask AI and Analyze Judgement. */
export function ThinkingLevelPage() {
  const me = useMe();
  const updateSettings = useUpdateSettings();
  const showSnackbar = useSnackbar();
  const current = updateSettings.isPending
    ? updateSettings.variables.thinking_level
    : me.data?.thinking_level;

  return (
    <div className="flex max-w-2xl flex-col gap-4 pt-4">
      <SectionHeader
        title="Thinking Level"
        supportingText="How much reasoning models think before answering. Applies to your questions in Ask AI and to Analyze Judgement; models that can't reason ignore it."
      />
      <Card>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Thinking level</legend>
          {LEVELS.map((level) => {
            const isSelected = current === level.value;
            return (
              <label
                key={level.value}
                className={cn(
                  "state-layer flex cursor-pointer items-start gap-3 rounded-medium border p-4 has-focus-visible:outline-2 has-focus-visible:outline-primary",
                  isSelected ? "border-primary bg-secondary-container" : "border-outline-variant",
                )}
              >
                <input
                  type="radio"
                  name="thinking_level"
                  value={level.value}
                  checked={isSelected}
                  disabled={updateSettings.isPending}
                  className="mt-1 size-5 accent-primary"
                  onChange={() =>
                    updateSettings.mutate(
                      { thinking_level: level.value },
                      { onSuccess: () => showSnackbar(`Thinking level: ${level.label}`) },
                    )
                  }
                />
                <span className="flex flex-col">
                  <span className="text-title-medium">{level.label}</span>
                  <span className="text-body-medium text-on-surface-variant">{level.description}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <ErrorNotice error={updateSettings.error} title="Could not save the thinking level" />
      </Card>
      <p className="flex items-start gap-2 text-body-small text-on-surface-variant">
        <Icon name="info" className="size-4 shrink-0" />
        Analyze Judgement reads long judgements in parts; those notes are always taken without thinking, and
        the final analysis uses your level.
      </p>
    </div>
  );
}
