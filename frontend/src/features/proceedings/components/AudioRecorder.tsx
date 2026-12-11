import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/shared/components/Button";
import { Checkbox } from "@/shared/components/Checkbox";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Notice } from "@/shared/components/Notice";
import { useMeta } from "@/shared/hooks/useMeta";
import { formatBytes } from "@/shared/lib/format";
import { AUDIO_FILE_ACCEPT, AUDIO_FILE_KINDS, getAudioType } from "../audioFile";
import { useTranscribe } from "../hooks";
import { TranscriptForm } from "./TranscriptForm";

/** `filename`: set for an uploaded file (shown, and sent as its name); none for a recording. */
type RecordingState =
  { kind: "idle" } | { kind: "recording" } | { kind: "recorded"; blob: Blob; url: string; filename?: string };

const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  return PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

/** Record in the browser or upload an audio file, transcribe (the Transcribe model in the master,
 *  else Whisper), review, then save as a proceeding. */
export function AudioRecorder({ caseId }: { caseId: string }) {
  const meta = useMeta();
  const transcribe = useTranscribe(caseId);
  const [recording, setRecording] = useState<RecordingState>({ kind: "idle" });
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [hasSpeakers, setHasSpeakers] = useState(true);
  const modelLabel = meta.data?.transcribe_model_label ?? null;
  const recorder = useRef<MediaRecorder | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileInputId = useId();
  const [fileError, setFileError] = useState<string | null>(null);
  const maxBytes = meta.data?.audio_max_bytes ?? DEFAULT_MAX_BYTES;

  // Revoke the object URL when the recording is replaced or the component unmounts (§12.3.5).
  useEffect(() => {
    return () => {
      if (recording.kind === "recorded") URL.revokeObjectURL(recording.url);
    };
  }, [recording]);
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);

  function chooseFile(file: File | undefined) {
    if (!file) return;
    setFileError(null);
    setMicrophoneError(null);
    setTranscript(null);
    transcribe.reset();
    const type = getAudioType(file);
    if (type === null) {
      setFileError(
        `“${file.name}” isn't an audio file the server takes: choose an ${AUDIO_FILE_KINDS} file.`,
      );
      return;
    }
    const blob = file.type === type ? file : new Blob([file], { type });
    setRecording({ kind: "recorded", blob, url: URL.createObjectURL(blob), filename: file.name });
  }

  async function startRecording() {
    setFileError(null);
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
    <div className="flex flex-col gap-4 pt-4">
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
            {recording.kind === "recorded" && !recording.filename ? "Record again" : "Start recording"}
          </Button>
        )}
        <div className="ml-auto">
          <label htmlFor={fileInputId} className="sr-only">
            Audio file to transcribe
          </label>
          <input
            id={fileInputId}
            ref={fileInput}
            type="file"
            accept={AUDIO_FILE_ACCEPT}
            className="hidden"
            onChange={(event) => {
              chooseFile(event.target.files?.[0]);
              event.target.value = ""; // the same file can be chosen again
            }}
          />
          <Button
            variant="outlined"
            icon="uploadFile"
            disabledReason={recording.kind === "recording" ? "Stop recording first" : null}
            onClick={() => fileInput.current?.click()}
          >
            Upload audio file
          </Button>
        </div>
      </div>
      {microphoneError ? <Notice tone="warning" title={microphoneError} /> : null}
      {fileError ? <Notice tone="warning" title={fileError} /> : null}

      {recording.kind === "recorded" ? (
        <div className="flex flex-col gap-3">
          {recording.filename ? (
            <p className="text-body-medium">
              {recording.filename}{" "}
              <span className="text-on-surface-variant">· {formatBytes(recording.blob.size)}</span>
            </p>
          ) : null}
          <audio controls src={recording.url} className="w-full max-w-md">
            <track kind="captions" />
          </audio>
          {isTooLarge ? (
            <Notice
              tone="warning"
              title={
                recording.filename
                  ? `The file is larger than ${formatBytes(maxBytes)}. Upload a shorter part, or save it as MP3 at a lower bitrate (64 kbps holds about 50 minutes).`
                  : `The recording is larger than ${formatBytes(maxBytes)}. Record a shorter part.`
              }
            />
          ) : null}
          {modelLabel ? (
            <Checkbox
              label="Label who spoke (Speaker 1, Speaker 2, …)"
              checked={hasSpeakers}
              supportingText={
                hasSpeakers
                  ? "Best for a hearing with several speakers. Names aren't checked against the case's."
                  : "One block of text, with the case's parties and advocates' names spelled as on the case."
              }
              onChange={(event) => setHasSpeakers(event.target.checked)}
            />
          ) : null}
          <Button
            className="self-start"
            icon="description"
            disabledReason={isTooLarge ? "The recording is too large to transcribe." : null}
            isLoading={transcribe.isPending}
            onClick={() =>
              transcribe.mutate(
                {
                  recording: recording.blob,
                  maxBytes,
                  hasSpeakers,
                  ...(recording.filename ? { filename: recording.filename } : {}),
                },
                { onSuccess: (result) => setTranscript(result.text) },
              )
            }
          >
            {recording.filename ? "Transcribe file" : "Transcribe recording"}
          </Button>
          {isTooLarge ? null : (
            <p className="text-body-small text-on-surface-variant">
              {modelLabel
                ? `Transcribed by ${modelLabel}, charged to your balance (its price is under Payment). `
                : "Transcribed by OpenAI Whisper. "}
              It can take a few minutes for a long hearing.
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
