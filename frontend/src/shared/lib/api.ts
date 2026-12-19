/**
 * The one API client (§12.3.8): base URL, auth header, JSON, error envelope,
 * a single token refresh on 401, and a timeout on every request (§12.3.6).
 * Feature `api.ts` modules are the only callers; components never call fetch.
 */
import { ApiError, toApiError } from "./apiError";
import { getToken, hasSignedInUser, refreshTokenOnce, signOutAfterAuthFailure } from "./token";

export const API_BASE_URL = `${import.meta.env.VITE_API_BASE_URL ?? ""}/api/v1`;
export const DEFAULT_TIMEOUT_MS = 30_000;

export type RequestOptions = {
  signal?: AbortSignal | undefined;
  headers?: Record<string, string>;
  /** null = no timeout (streams: the server sends heartbeats instead). */
  timeoutMs?: number | null;
  accept?: string;
};

type RequestBody = { json?: unknown; form?: FormData };

/** Cancelled when the caller aborts OR after the timeout, whichever comes first. */
export function combineSignals(
  signal: AbortSignal | undefined,
  timeoutMs: number | null,
): AbortSignal | undefined {
  const signals = [signal, timeoutMs === null ? undefined : AbortSignal.timeout(timeoutMs)].filter(
    (item): item is AbortSignal => item !== undefined,
  );
  if (signals.length <= 1) return signals[0];
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const item of signals) {
    if (item.aborted) controller.abort(item.reason);
    item.addEventListener("abort", () => controller.abort(item.reason), { once: true });
  }
  return controller.signal;
}

async function buildHeaders(
  options: RequestOptions,
  body: RequestBody,
  refreshedToken: string | null,
): Promise<Record<string, string>> {
  const token = refreshedToken ?? (await getToken());
  return {
    Accept: options.accept ?? "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(body.json !== undefined ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
  };
}

/** Low-level request; resolves with the Response once it is known not to be a 401. */
export async function sendRequest(
  method: string,
  path: string,
  body: RequestBody = {},
  options: RequestOptions = {},
  refreshedToken: string | null = null,
): Promise<Response> {
  const isRetry = refreshedToken !== null;
  const init: RequestInit = { method, headers: await buildHeaders(options, body, refreshedToken) };
  const signal = combineSignals(
    options.signal,
    options.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : options.timeoutMs,
  );
  if (signal) init.signal = signal;
  if (body.json !== undefined) init.body = JSON.stringify(body.json);
  else if (body.form) init.body = body.form; // no Content-Type: the browser adds the multipart boundary

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    // Checked by name: DOMException can come from another realm (worker, test runner).
    const errorName = error instanceof Error || error instanceof DOMException ? error.name : "";
    if (
      errorName === "TimeoutError" ||
      (errorName === "AbortError" && signal?.reason instanceof Error && signal.reason.name === "TimeoutError")
    ) {
      throw new ApiError(0, "timeout", "The server took too long to answer. Please try again.");
    }
    if (errorName === "AbortError") throw error;
    throw new ApiError(
      0,
      "network_error",
      "Could not reach the server. Check your connection and try again.",
    );
  }
  if (response.status === 401 && !isRetry && hasSignedInUser()) {
    const token = await refreshTokenOnce();
    if (token) return sendRequest(method, path, body, options, token); // retry once after the shared refresh
  }
  if (response.status === 401 && isRetry) await signOutAfterAuthFailure();
  return response;
}

export async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  get: async <T>(path: string, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("GET", path, {}, options)),
  post: async <T>(path: string, json: unknown = {}, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("POST", path, { json }, options)),
  put: async <T>(path: string, json: unknown, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("PUT", path, { json }, options)),
  delete: async <T = undefined>(path: string, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("DELETE", path, {}, options)),
  postForm: async <T>(path: string, form: FormData, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("POST", path, { form }, options)),
  putForm: async <T>(path: string, form: FormData, options?: RequestOptions) =>
    parseResponse<T>(await sendRequest("PUT", path, { form }, options)),
};

/** Path segment encoder for ids, categories ("court proceedings") and filenames. */
export const encodeSegment = (value: string) => encodeURIComponent(value);

/** A fresh key per user action; React Query's own retry reuses it (§10.2). */
export const createIdempotencyKey = () => crypto.randomUUID();
