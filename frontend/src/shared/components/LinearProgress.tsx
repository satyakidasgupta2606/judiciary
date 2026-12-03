import { cn } from "@/shared/lib/cn";

/** Determinate when `percent` is given, otherwise indeterminate. Native <progress>: no inline styles. */
export function LinearProgress({
  label,
  percent,
  className,
}: {
  label: string;
  percent?: number | null;
  className?: string;
}) {
  return (
    <progress
      aria-label={label}
      max={100}
      {...(percent === null || percent === undefined ? {} : { value: percent })}
      className={cn(
        "h-1 w-full appearance-none overflow-hidden rounded-full bg-secondary-container",
        "[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-secondary-container",
        "[&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary",
        className,
      )}
    />
  );
}
