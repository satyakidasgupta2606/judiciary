/**
 * File upload with progress (§12.3.4). `fetch` cannot report upload progress,
 * so this one helper uses XMLHttpRequest. Client checks are for fast feedback
 * only; the server checks size, type and magic bytes again.
 */
import { API_BASE_URL } from "./api";
import { ApiError } from "./apiError";
import { getToken } from "./token";

const UPLOAD_TIMEOUT_MS = 10 * 60_000;

export type UploadOptions = {
  field?: string;
  extraFields?: Record<string, string>;
  maxBytes?: number;
  accept?: string[];
  headers?: Record<string, string>;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
};

type Envelope = { code?: string; message?: string; details?: unknown; request_id?: string };

export async function uploadFile<T>(
  path: string,
  file: File | Blob,
  options: UploadOptions = {},
): Promise<T> {
  const {
    field = "file",
    extraFields = {},
    maxBytes = 50 * 1024 * 1024,
    accept,
    headers = {},
    onProgress,
    signal,
  } = options;
  if (file.size > maxBytes) {
    throw new ApiError(413, "payload_too_large", `File is larger than ${Math.round(maxBytes / 1048576)} MB.`);
  }
  if (accept && file.type && !accept.includes(file.type)) {
    throw new ApiError(415, "unsupported_media_type", "This file type isn't accepted.");
  }

  const form = new FormData();
  for (const [name, value] of Object.entries(extraFields)) form.append(name, value);
  form.append(field, file, file instanceof File ? file.name : "upload");
  const token = await getToken();

  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${API_BASE_URL}${path}`);
    request.timeout = options.timeoutMs ?? UPLOAD_TIMEOUT_MS;
    if (token) request.setRequestHeader("Authorization", `Bearer ${token}`);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      let body: Envelope = {};
      try {
        body = JSON.parse(request.responseText) as Envelope;
      } catch {
        /* empty or non-JSON body */
      }
      if (request.status >= 200 && request.status < 300) resolve(body as T);
      else {
        reject(
          new ApiError(
            request.status,
            body.code ?? "unknown",
            body.message ?? request.statusText,
            body.details,
            body.request_id ?? request.getResponseHeader("X-Request-ID"),
          ),
        );
      }
    };
    request.onerror = () => reject(new ApiError(0, "network_error", "Upload failed: check your connection."));
    request.ontimeout = () =>
      reject(new ApiError(0, "timeout", "The upload took too long. Please try again."));
    request.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    if (signal?.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(form);
  });
}
