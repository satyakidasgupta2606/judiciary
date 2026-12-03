import { useId, type InputHTMLAttributes } from "react";
import { cn } from "@/shared/lib/cn";
import { Icon } from "./Icon";

type SearchBarProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Accessible name; M3 search bars show a hint (the placeholder) instead of a label. */
  label: string;
  className?: string;
};

/**
 * M3 search bar: 56 px, fully rounded, surface-container-high, a leading search
 * icon and a hint. A separate component from text fields, which always show their
 * label (§3.10.6).
 */
export function SearchBar({ label, className, ...props }: SearchBarProps) {
  const id = useId();
  return (
    <div
      className={cn(
        "flex h-14 min-w-0 items-center gap-4 rounded-full bg-surface-container-high px-4 text-on-surface",
        "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary",
        className,
      )}
    >
      <Icon name="search" className="text-on-surface" />
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        className="h-full min-w-0 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
        {...props}
      />
    </div>
  );
}
