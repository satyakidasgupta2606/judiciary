import { cva, type VariantProps } from "class-variance-authority";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";

const statusChipStyles = cva(
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-small px-2 text-label-medium",
  {
    variants: {
      tone: {
        success: "bg-success-container text-on-success-container",
        warning: "bg-warning-container text-on-warning-container",
        error: "bg-error-container text-on-error-container",
        neutral: "bg-surface-container-highest text-on-surface-variant",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

/** Non-interactive status label. Always icon + text: state is never shown by colour alone. */
export function StatusChip({
  tone,
  icon,
  label,
}: VariantProps<typeof statusChipStyles> & { icon: IconName; label: string }) {
  return (
    <span className={statusChipStyles({ tone })}>
      <Icon name={icon} className="size-4" />
      {label}
    </span>
  );
}
