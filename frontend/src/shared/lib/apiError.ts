/** Error from the API's envelope {code, message, details, request_id} (§12.1). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Envelope = { code?: string; message?: string; details?: unknown; request_id?: string | null };

export async function toApiError(response: Response): Promise<ApiError> {
  let body: Envelope = {};
  try {
    body = (await response.json()) as Envelope;
  } catch {
    /* non-JSON error (proxy, network) */
  }
  return new ApiError(
    response.status,
    body.code ?? "unknown",
    body.message || response.statusText || "Request failed.",
    body.details,
    body.request_id ?? response.headers.get("X-Request-ID"),
  );
}

/** Cancelled by the caller (left the page, pressed Stop): not an error to show. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Could not reach the server. Check your connection and try again.";
}
