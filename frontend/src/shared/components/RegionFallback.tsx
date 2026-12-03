import type { FallbackProps } from "react-error-boundary";
import { Button } from "./Button";
import { Notice } from "./Notice";

export function RegionFallback({ resetErrorBoundary }: FallbackProps) {
  return (
    <Notice
      tone="error"
      title="Something went wrong in this section."
      action={
        <Button variant="text" onClick={resetErrorBoundary}>
          Try again
        </Button>
      }
    />
  );
}
