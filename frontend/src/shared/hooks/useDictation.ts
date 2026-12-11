import { useCallback, useEffect, useRef, useState } from "react";

/** The browser's speech recognition (Chrome, Edge, Safari): not in TypeScript's DOM types yet. */
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionConstructor = new () => Recognition;

function getRecognition(): RecognitionConstructor | null {
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

// Chrome ends recognition after a few seconds without speech, and now and then mid-dictation:
// it starts again by itself until Stop, up to this long, so a pause doesn't end dictation.
const DICTATION_MAX_MS = 30 * 60_000;
const FATAL_ERRORS = new Set([
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
  "network",
  "language-not-supported",
]);

const ERROR_TEXT: Record<string, string> = {
  "not-allowed": "Microphone access was refused. Allow it in the browser's address bar, then try again.",
  "service-not-allowed":
    "Microphone access was refused. Allow it in the browser's address bar, then try again.",
  "audio-capture": "No microphone was found.",
  network: "Dictation needs an internet connection.",
};

/**
 * Speech to text with the browser's own recognition. Finished phrases go to `onText` as they
 * come; `interim` holds the words still being recognised. Listens until `stop` (or
 * DICTATION_MAX_MS), carrying on through pauses.
 */
export function useDictation(onText: (text: string) => void, language = "en-IN") {
  const [isListening, setIsListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const isStoppedRef = useRef(true); // by the user, an error, or the time limit
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const isSupported = getRecognition() !== null;

  const stop = useCallback(() => {
    isStoppedRef.current = true;
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Constructor = getRecognition();
    if (!Constructor) return;
    isStoppedRef.current = false;
    const startedAt = Date.now();

    const listen = () => {
      const recognition = new Constructor();
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let pending = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (!result) continue;
          if (result.isFinal) onTextRef.current(result[0].transcript.trim());
          else pending += result[0].transcript;
        }
        setInterim(pending);
      };
      recognition.onerror = (event) => {
        if (FATAL_ERRORS.has(event.error)) {
          isStoppedRef.current = true;
          setError(ERROR_TEXT[event.error] ?? "Dictation stopped unexpectedly. Try again.");
        }
      };
      recognition.onend = () => {
        setInterim("");
        recognitionRef.current = null;
        if (!isStoppedRef.current && Date.now() - startedAt < DICTATION_MAX_MS) {
          try {
            listen(); // a pause or Chrome's own cut-off: keep listening
            return;
          } catch {
            // could not start again: end as below
          }
        }
        isStoppedRef.current = true;
        setIsListening(false);
      };
      recognitionRef.current = recognition;
      recognition.start();
    };

    setError(null);
    setIsListening(true);
    listen();
  }, [language]);

  useEffect(
    () => () => {
      isStoppedRef.current = true;
      recognitionRef.current?.stop(); // stop listening when the box goes away
    },
    [],
  );

  return { isSupported, isListening, interim, error, start, stop };
}
