import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import { uploadFile } from "@/shared/lib/upload";
import type { DocumentUpload, TranscriptCreate, Transcription } from "./types";

const TRANSCRIPTION_TIMEOUT_MS = 5 * 60_000; // a long hearing can take minutes to transcribe

function getRecordingExtension(type: string): string {
  if (type.includes("ogg")) return "ogg";
  if (type.includes("mp4")) return "m4a";
  return "webm";
}

export const proceedingsApi = {
  /** `hasSpeakers`: Gemini 3.5 Transcribe labels who spoke (ignored by Whisper). `filename`: an
   *  uploaded file's own name (a browser recording is named recording.webm etc.). */
  transcribe: (
    caseId: string,
    recording: Blob,
    maxBytes: number,
    hasSpeakers: boolean,
    filename?: string,
    signal?: AbortSignal,
  ) =>
    uploadFile<Transcription>(
      `/cases/${encodeSegment(caseId)}/transcriptions`,
      new File([recording], filename ?? `recording.${getRecordingExtension(recording.type)}`, {
        type: recording.type,
      }),
      {
        field: "audio",
        extraFields: { has_speakers: String(hasSpeakers) },
        maxBytes,
        timeoutMs: TRANSCRIPTION_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
    ),
  createTranscript: (caseId: string, body: TranscriptCreate) =>
    api.post<DocumentUpload>(`/cases/${encodeSegment(caseId)}/transcripts`, body, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
};
