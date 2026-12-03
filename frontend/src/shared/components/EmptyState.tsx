import type { ReactNode } from "react";

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-medium border border-dashed border-outline-variant px-4 py-8 text-center text-body-medium text-on-surface-variant">
      {children}
    </p>
  );
}
