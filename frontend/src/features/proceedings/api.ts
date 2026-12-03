import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import { uploadFile } from "@/shared/lib/upload";
import type { DocumentUpload, TranscriptCreate, Transcription } from "./types";

const TRANSCRIPTION_TIMEOUT_MS = 5 * 60_000; // Whisper can take minutes for a long hearing

function getRecordingExtension(type: string): string {
  if (type.includes("ogg")) return "ogg";
  if (type.includes("mp4")) return "m4a";
  return "webm";
}

export const proceedingsApi = {
  transcribe: (caseId: string, recording: Blob, maxBytes: number, signal?: AbortSignal) =>
    uploadFile<Transcription>(
      `/cases/${encodeSegment(caseId)}/transcriptions`,
      new File([recording], `recording.${getRecordingExtension(recording.type)}`, { type: recording.type }),
      { field: "audio", maxBytes, timeoutMs: TRANSCRIPTION_TIMEOUT_MS, ...(signal ? { signal } : {}) },
    ),
  createTranscript: (caseId: string, body: TranscriptCreate) =>
    api.post<DocumentUpload>(`/cases/${encodeSegment(caseId)}/transcripts`, body, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
};
