import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";

type ExpansionPanelProps = {
  summary: ReactNode;
  icon?: IconName;
  isDefaultOpen?: boolean;
  className?: string;
  /** Opened or closed (e.g. to load what it shows only once opened). */
  onToggle?: (isOpen: boolean) => void;
  children: ReactNode;
};

/** Native <details>: keyboard and screen-reader support for free. */
export function ExpansionPanel({
  summary,
  icon,
  isDefaultOpen = false,
  className,
  onToggle,
  children,
}: ExpansionPanelProps) {
  return (
    <details
      open={isDefaultOpen}
      onToggle={onToggle ? (event) => onToggle(event.currentTarget.open) : undefined}
      className={cn("group rounded-medium bg-surface-container", className)}
    >
      <summary
        className={cn(
          "state-layer flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-medium px-4 py-3 text-title-small",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        )}
      >
        {icon ? <Icon name={icon} className="size-5 text-on-surface-variant" /> : null}
        <span className="min-w-0 flex-1">{summary}</span>
        <Icon
          name="keyboardArrowDown"
          className="size-5 text-on-surface-variant transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
