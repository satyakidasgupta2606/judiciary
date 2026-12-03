import { cn } from "@/shared/lib/cn";

/** Indeterminate circular progress indicator (decorative; pair it with text). */
export function CircularProgress({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-6 animate-spin rounded-full border-[3px] border-current border-t-transparent",
        "motion-reduce:animate-none",
        className,
      )}
    />
  );
}
