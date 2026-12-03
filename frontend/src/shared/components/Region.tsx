import type { ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { reportError } from "@/shared/lib/report";
import { RegionFallback } from "./RegionFallback";

/** Error boundary around a major region so one failure never blanks the app (§3.7). */
export function Region({ children, resetKey }: { children: ReactNode; resetKey?: string }) {
  return (
    <ErrorBoundary
      FallbackComponent={RegionFallback}
      onError={reportError}
      resetKeys={resetKey ? [resetKey] : []}
    >
      {children}
    </ErrorBoundary>
  );
}
