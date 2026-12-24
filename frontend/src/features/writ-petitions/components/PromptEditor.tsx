import { Button } from "@/shared/components/Button";
import { Checkbox } from "@/shared/components/Checkbox";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { TextArea } from "@/shared/components/TextArea";
import type { WritSection } from "../types";

export type EditableSection = WritSection & { isIncluded: boolean };

const PARTS = [
  { key: "role", label: "Role", rows: 2 },
  { key: "task", label: "Task", rows: 2 },
  { key: "inputs", label: "Inputs", rows: 5 },
  { key: "rules", label: "Strict Rules", rows: 6 },
] as const;

/**
 * The petition's sections, in order, each with its own prompt. Every part (Role, Task, Inputs,
 * Strict Rules) can be changed; a section can be left out; Reset brings back the default.
 */
export function PromptEditor({
  sections,
  defaults,
  onChange,
}: {
  sections: EditableSection[];
  defaults: WritSection[];
  onChange: (sections: EditableSection[]) => void;
}) {
  const update = (index: number, changes: Partial<EditableSection>) =>
    onChange(sections.map((section, at) => (at === index ? { ...section, ...changes } : section)));

  return (
    <div className="flex flex-col gap-2">
      {sections.map((section, index) => {
        const original = defaults.find((item) => item.key === section.key);
        const isChanged =
          original !== undefined && PARTS.some((part) => original[part.key] !== section[part.key]);
        return (
          <div key={section.key} className="flex items-start gap-1">
            <Checkbox
              label={`Include ${section.title}`}
              className="pt-1 [&>span]:sr-only"
              checked={section.isIncluded}
              onChange={(event) => update(index, { isIncluded: event.target.checked })}
            />
            <ExpansionPanel
              className="min-w-0 flex-1"
              summary={
                <span className={section.isIncluded ? "" : "text-on-surface-variant line-through"}>
                  {index + 1}. {section.title}
                  {isChanged ? <span className="ml-2 text-label-medium text-primary">· changed</span> : null}
                </span>
              }
            >
              <div className="flex flex-col gap-3">
                {PARTS.map((part) => (
                  <TextArea
                    key={part.key}
                    label={part.label}
                    rows={part.rows}
                    maxLength={8000}
                    value={section[part.key]}
                    onChange={(event) => update(index, { [part.key]: event.target.value })}
                  />
                ))}
                {original && isChanged ? (
                  <Button
                    variant="text"
                    icon="history"
                    className="self-start"
                    onClick={() => update(index, { ...original })}
                  >
                    Reset to default
                  </Button>
                ) : null}
              </div>
            </ExpansionPanel>
          </div>
        );
      })}
    </div>
  );
}
