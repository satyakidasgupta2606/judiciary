import { useEffect, useId, useRef, useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LinearProgress } from "@/shared/components/LinearProgress";
import { useMeta } from "@/shared/hooks/useMeta";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { isAbortError } from "@/shared/lib/apiError";
import { formatBytes } from "@/shared/lib/format";
import { useUploadDocument } from "../hooks";

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

/** PDF upload with progress and Cancel (§12.3.4). */
export function UploadForm({ caseId, category, label }: { caseId: string; category: string; label: string }) {
  const meta = useMeta();
  const uploadDocument = useUploadDocument(caseId, category);
  const showSnackbar = useSnackbar();
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const inputId = useId();
  const [percent, setPercent] = useState<number | null>(null);
  const maxBytes = meta.data?.upload_max_bytes ?? DEFAULT_MAX_BYTES;

  useEffect(() => () => controller.current?.abort(), []); // leaving the page cancels the upload

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) return;
    controller.current = new AbortController();
    setPercent(0);
    uploadDocument.mutate(
      { file, maxBytes, onProgress: setPercent, signal: controller.current.signal },
      {
        onSuccess: (result) => {
          if (input.current) input.current.value = "";
          showSnackbar(`Saved ${result.document.filename} — embedding in the background`);
        },
        onSettled: () => setPercent(null),
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label htmlFor={inputId} className="text-body-medium text-on-surface-variant">
        {label}
      </label>
      <div className="flex flex-col gap-2 medium:flex-row medium:items-center">
        <input
          id={inputId}
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          className="min-h-12 flex-1 text-body-medium file:mr-3 file:h-10 file:rounded-full file:border file:border-outline file:bg-transparent file:px-4 file:text-label-large file:text-primary"
        />
        {uploadDocument.isPending ? (
          <Button variant="text" icon="close" onClick={() => controller.current?.abort()}>
            Cancel
          </Button>
        ) : (
          <Button type="submit" icon="cloudUpload">
            Upload
          </Button>
        )}
      </div>
      {percent !== null ? <LinearProgress label="Upload progress" percent={percent} /> : null}
      <p className="text-body-small text-on-surface-variant">
        PDF with selectable text, up to {formatBytes(maxBytes)}. Scanned images are not read (no OCR).
      </p>
      {uploadDocument.error && !isAbortError(uploadDocument.error) ? (
        <ErrorNotice error={uploadDocument.error} title="Upload failed" />
      ) : null}
    </form>
  );
}
