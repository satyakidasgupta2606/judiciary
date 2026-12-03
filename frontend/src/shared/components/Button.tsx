import type { VariantProps } from "class-variance-authority";
import { useId, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { buttonStyles } from "./buttonStyles";
import { CircularProgress } from "./CircularProgress";
import { Icon } from "./Icon";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonStyles> & {
    icon?: IconName;
    isLoading?: boolean;
    /**
     * Why the button can't be used right now (§3.10.7). The button stays focusable
     * (aria-disabled), so keyboard and screen-reader users reach it and hear the
     * reason; mouse users see it as a tooltip.
     */
    disabledReason?: string | null;
  };

export function Button({
  variant,
  className,
  type = "button",
  icon,
  isLoading = false,
  disabled,
  disabledReason,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const reasonId = useId();
  const isBlocked = Boolean(disabledReason) && !isLoading;
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isBlocked) {
      event.preventDefault(); // also stops a submit button from submitting
      return;
    }
    onClick?.(event);
  };
  return (
    <>
      <button
        type={type}
        // M3: a leading icon shortens the padding on its side (16 px; text buttons 12 px before, 16 px after).
        className={cn(
          buttonStyles({ variant }),
          icon && (variant === "text" ? "pr-4 pl-3" : "pl-4"),
          className,
        )}
        disabled={disabled === true || isLoading}
        aria-disabled={isBlocked || undefined}
        aria-describedby={isBlocked ? reasonId : undefined}
        title={isBlocked ? (disabledReason ?? undefined) : undefined}
        aria-busy={isLoading || undefined}
        onClick={handleClick}
        {...props}
      >
        {isLoading ? (
          <CircularProgress className="size-4.5" />
        ) : icon ? (
          <Icon name={icon} className="size-4.5" />
        ) : null}
        {children}
      </button>
      {isBlocked ? (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
