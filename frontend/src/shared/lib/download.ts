/**
 * Protected files (§12.3.5): fetched with the Authorization header as a blob,
 * then saved through a temporary object URL that is always revoked.
 */
import { sendRequest } from "./api";
import { toApiError } from "./apiError";

const DOWNLOAD_TIMEOUT_MS = 120_000;

export function getFilenameFromDisposition(disposition: string | null): string | undefined {
  if (!disposition) return undefined;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) return decodeURIComponent(encoded);
  return /filename="([^"]+)"/i.exec(disposition)?.[1];
}

export async function fetchBlob(path: string, signal?: AbortSignal) {
  const response = await sendRequest(
    "GET",
    path,
    {},
    { signal, accept: "*/*", timeoutMs: DOWNLOAD_TIMEOUT_MS },
  );
  if (!response.ok) throw await toApiError(response);
  return {
    blob: await response.blob(),
    filename: getFilenameFromDisposition(response.headers.get("Content-Disposition")), // exposed by CORS (§6)
  };
}

export async function saveFile(path: string, fallbackName: string, signal?: AbortSignal) {
  const { blob, filename } = await fetchBlob(path, signal);
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), {
    href: url,
    download: filename ?? fallbackName,
    rel: "noopener",
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // free memory
}

/**
 * Opens a file (e.g. a PDF) in a new tab. The tab is opened at once, inside the click, so
 * pop-up blockers allow it, then shown the file once fetched. If the browser blocks the tab
 * anyway, the file is downloaded instead.
 */
export async function openFile(path: string, fallbackName: string, signal?: AbortSignal) {
  const tab = window.open("", "_blank");
  if (!tab) return saveFile(path, fallbackName, signal);
  tab.opener = null; // the new tab can't reach back into this page
  try {
    const { blob } = await fetchBlob(path, signal);
    const url = URL.createObjectURL(blob);
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // after the tab has loaded it
  } catch (error) {
    tab.close();
    throw error;
  }
}
