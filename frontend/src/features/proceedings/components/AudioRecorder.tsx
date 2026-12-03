import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Notice } from "@/shared/components/Notice";
import { useMeta } from "@/shared/hooks/useMeta";
import { formatBytes } from "@/shared/lib/format";
import { useTranscribe } from "../hooks";
import { TranscriptForm } from "./TranscriptForm";

type RecordingState =
  { kind: "idle" } | { kind: "recording" } | { kind: "recorded"; blob: Blob; url: string };

const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  return PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

/** Record in the browser, transcribe (Whisper), review, then save as a proceeding. */
export function AudioRecorder({ caseId }: { caseId: string }) {
  const meta = useMeta();
  const transcribe = useTranscribe(caseId);
  const [recording, setRecording] = useState<RecordingState>({ kind: "idle" });
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const maxBytes = meta.data?.audio_max_bytes ?? DEFAULT_MAX_BYTES;

  // Revoke the object URL when the recording is replaced or the component unmounts (§12.3.5).
  useEffect(() => {
    return () => {
      if (recording.kind === "recorded") URL.revokeObjectURL(recording.url);
    };
  }, [recording]);
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);

  async function startRecording() {
    setMicrophoneError(null);
    setTranscript(null);
    transcribe.reset();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const parts: BlobPart[] = [];
      mediaRecorder.ondataavailable = (event) => parts.push(event.data);
      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(parts, { type: mediaRecorder.mimeType.split(";")[0] || "audio/webm" });
        setRecording({ kind: "recorded", blob, url: URL.createObjectURL(blob) });
      };
      recorder.current = mediaRecorder;
      mediaRecorder.start();
      setRecording({ kind: "recording" });
    } catch {
      setMicrophoneError("Microphone access was blocked or no microphone is available.");
    }
  }

  const isTooLarge = recording.kind === "recorded" && recording.blob.size > maxBytes;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {recording.kind === "recording" ? (
          <>
            <Button variant="danger" icon="stop" onClick={() => recorder.current?.stop()}>
              Stop recording
            </Button>
            <span role="status" className="text-body-medium text-error">
              Recording…
            </span>
          </>
        ) : (
          <Button variant="tonal" icon="mic" onClick={() => void startRecording()}>
            {recording.kind === "recorded" ? "Record again" : "Start recording"}
          </Button>
        )}
      </div>
      {microphoneError ? <Notice tone="warning" title={microphoneError} /> : null}

      {recording.kind === "recorded" ? (
        <div className="flex flex-col gap-3">
          <audio controls src={recording.url} className="w-full max-w-md">
            <track kind="captions" />
          </audio>
          {isTooLarge ? (
            <Notice
              tone="warning"
              title={`The recording is larger than ${formatBytes(maxBytes)}. Record a shorter part.`}
            />
          ) : null}
          <Button
            className="self-start"
            icon="description"
            disabledReason={isTooLarge ? "The recording is too large to transcribe." : null}
            isLoading={transcribe.isPending}
            onClick={() =>
              transcribe.mutate(
                { recording: recording.blob, maxBytes },
                { onSuccess: (result) => setTranscript(result.text) },
              )
            }
          >
            Transcribe recording
          </Button>
          {isTooLarge ? null : (
            <p className="text-body-small text-on-surface-variant">
              Transcription can take a few minutes for a long hearing.
            </p>
          )}
          <ErrorNotice error={transcribe.error} title="Transcription failed" />
        </div>
      ) : null}

      {transcript !== null ? (
        <TranscriptForm
          key={transcript}
          caseId={caseId}
          initialText={transcript}
          onSaved={() => {
            setTranscript(null);
            setRecording({ kind: "idle" });
          }}
        />
      ) : null}
    </div>
  );
}
