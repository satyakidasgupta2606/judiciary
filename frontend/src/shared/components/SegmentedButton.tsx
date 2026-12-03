import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";

export type SegmentOption<T extends string> = { value: T; label: string; icon: IconName };

type SegmentedButtonProps<T extends string> = {
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
};

/** M3 single-select segmented button (a radio group). */
export function SegmentedButton<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedButtonProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full border border-outline">
      {options.map((option, index) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(option.value)}
            className={cn(
              "state-layer touch-target flex h-10 min-w-0 flex-1 items-center justify-center gap-1 px-2 text-label-large",
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              index === 0 && "rounded-l-full",
              index === options.length - 1 && "rounded-r-full",
              index > 0 && "border-l border-outline",
              isSelected ? "bg-secondary-container text-on-secondary-container" : "text-on-surface",
            )}
          >
            <Icon name={isSelected ? "check" : option.icon} className="size-4.5" />
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
