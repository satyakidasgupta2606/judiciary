import { CircularProgress } from "./CircularProgress";

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <p role="status" className="flex items-center gap-3 py-6 text-body-medium text-on-surface-variant">
      <CircularProgress className="text-primary" />
      {label}
    </p>
  );
}
