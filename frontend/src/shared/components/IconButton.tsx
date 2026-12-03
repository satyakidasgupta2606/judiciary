import { cva, type VariantProps } from "class-variance-authority";
import { useId, type ButtonHTMLAttributes } from "react";
import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";

const iconButtonStyles = cva(
  "state-layer touch-target inline-flex size-10 shrink-0 items-center justify-center rounded-full " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
    "disabled:pointer-events-none disabled:text-on-surface/38 " +
    "aria-disabled:cursor-not-allowed aria-disabled:text-on-surface/38",
  {
    variants: {
      variant: {
        standard: "text-on-surface-variant",
        filled: "bg-primary text-on-primary disabled:bg-on-surface/12",
        tonal: "bg-secondary-container text-on-secondary-container disabled:bg-on-surface/12",
        danger: "text-error",
      },
    },
    defaultVariants: { variant: "standard" },
  },
);

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> &
  VariantProps<typeof iconButtonStyles> & {
    icon: IconName;
    /** Required: icon-only buttons need an accessible name. */
    label: string;
    /** Why it can't be used right now (§3.10.7); it stays focusable and the reason is announced. */
    disabledReason?: string | null;
  };

export function IconButton({
  icon,
  label,
  variant,
  className,
  type = "button",
  disabledReason,
  onClick,
  ...props
}: IconButtonProps) {
  const reasonId = useId();
  const isBlocked = Boolean(disabledReason);
  return (
    <>
      <button
        type={type}
        aria-label={label}
        aria-disabled={isBlocked || undefined}
        aria-describedby={isBlocked ? reasonId : undefined}
        title={disabledReason ? `${label}: ${disabledReason}` : label}
        className={cn(iconButtonStyles({ variant }), className)}
        onClick={(event) => {
          if (isBlocked) event.preventDefault();
          else onClick?.(event);
        }}
        {...props}
      >
        <Icon name={icon} />
      </button>
      {isBlocked ? (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
