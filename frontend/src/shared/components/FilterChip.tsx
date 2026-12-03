import { cn } from "@/shared/lib/cn";
import { Icon } from "./Icon";

type FilterChipProps = {
  label: string;
  isSelected: boolean;
  onToggle: () => void;
};

/** M3 filter chip: 32 px high, small radius, check mark when selected; 48 px touch target. */
export function FilterChip({ label, isSelected, onToggle }: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onToggle}
      className={cn(
        "state-layer touch-target inline-flex h-8 items-center gap-2 rounded-small px-4 text-label-large",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        isSelected
          ? "bg-secondary-container pl-2 text-on-secondary-container"
          : "border border-outline text-on-surface-variant",
      )}
    >
      {isSelected ? <Icon name="check" className="size-4.5" /> : null}
      {label}
    </button>
  );
}
