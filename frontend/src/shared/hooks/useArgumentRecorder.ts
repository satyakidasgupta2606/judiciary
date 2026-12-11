import { useCallback, useEffect, useRef } from "react";

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

const pickType = () =>
  typeof MediaRecorder === "undefined"
    ? ""
    : (PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "");

/**
 * Records the speaker's voice while they dictate one argument: starts with the first Dictate,
 * pauses when they stop, resumes when they dictate again, and hands over one recording when
 * the argument is saved. Without MediaRecorder or microphone access it records nothing (the
 * argument is still saved, without audio).
 */
export function useArgumentRecorder() {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const release = () => {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
    chunksRef.current = [];
  };

  const resume = useCallback(async () => {
    const recorder = recorderRef.current;
    if (recorder) {
      if (recorder.state === "paused") recorder.resume();
      return;
    }
    if (typeof MediaRecorder === "undefined" || !("mediaDevices" in navigator)) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = pickType();
      const next = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      next.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      next.start();
      recorderRef.current = next;
    } catch {
      // No microphone access for recording: the dictated text is still kept.
    }
  }, []);

  const pause = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.pause();
  }, []);

  /** Ends the recording and returns it (null if nothing was recorded). */
  const finish = useCallback(
    () =>
      new Promise<Blob | null>((resolve) => {
        const recorder = recorderRef.current;
        if (!recorder || recorder.state === "inactive") {
          release();
          resolve(null);
          return;
        }
        recorder.onstop = () => {
          const audio = chunksRef.current.length
            ? new Blob(chunksRef.current, { type: recorder.mimeType })
            : null;
          release();
          resolve(audio);
        };
        recorder.stop();
      }),
    [],
  );

  useEffect(() => () => release(), []); // let go of the microphone when the box goes away

  return { resume, pause, finish };
}
