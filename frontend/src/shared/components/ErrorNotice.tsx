import { Link } from "react-router";
import { ApiError } from "@/shared/lib/apiError";
import { Button } from "./Button";
import { Notice } from "./Notice";

type ErrorNoticeProps = { error: unknown; title?: string; onRetry?: () => void };

/** One way to show API errors everywhere (§12.3.3): message, a hint by code, retry, reference id. */
export function ErrorNotice({ error, title = "Something went wrong", onRetry }: ErrorNoticeProps) {
  if (!error) return null;
  const apiError = error instanceof ApiError ? error : null;
  return (
    <Notice
      tone="error"
      title={title}
      action={
        onRetry ? (
          <Button variant="text" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      <p>{apiError?.message ?? "Could not reach the server. Check your connection and try again."}</p>
      {apiError?.code === "rate_limited" ? <p>Please wait a moment before trying again.</p> : null}
      {apiError?.code === "insufficient_balance" ? (
        <p>
          <Link to="/payment" className="font-medium underline">
            Top up under Payment
          </Link>
        </p>
      ) : null}
      {apiError?.requestId ? <p className="mt-1 text-body-small">Reference: {apiError.requestId}</p> : null}
    </Notice>
  );
}
