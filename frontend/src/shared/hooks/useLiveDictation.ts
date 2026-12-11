import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "@/shared/lib/api";
import { getToken } from "@/shared/lib/token";

const WORKLET_URL = "/pcm-worklet.js"; // public/: same origin, as the CSP requires

type ServerMessage =
  | { type: "ready"; model_label: string }
  | { type: "interim"; text: string }
  | { type: "final"; text: string }
  | { type: "done"; seconds: number }
  | { type: "error"; code: string | null; message: string | null };

const MICROPHONE_ERROR =
  "Microphone access was refused. Allow it in the browser's address bar, then try again.";

/** The WebSocket address for an API path, on the page's own host (ws: or wss:). */
export function toSocketUrl(path: string, pageUrl = window.location.href): string {
  const url = new URL(`${API_BASE_URL}${path}`, pageUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export const isLiveDictationSupported = () =>
  typeof WebSocket !== "undefined" &&
  typeof AudioWorkletNode !== "undefined" &&
  typeof (navigator as Partial<Navigator>).mediaDevices !== "undefined";

/**
 * Speech to text with the Live Transcribe model in the master (Gemini 3.5 Transcribe live),
 * through this app's server, which meters it (charged to the Lead Judge). The same shape as
 * useDictation: finished words go to `onText`; `interim` holds the words still being recognised.
 */
export function useLiveDictation(token: string, onText: (text: string) => void) {
  const [isListening, setIsListening] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<{ context: AudioContext; stream: MediaStream } | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const stopMicrophone = useCallback(() => {
    const audio = audioRef.current;
    audioRef.current = null;
    audio?.stream.getTracks().forEach((track) => track.stop());
    void audio?.context.close().catch(() => undefined);
  }, []);

  const finish = useCallback(() => {
    stopMicrophone();
    socketRef.current = null;
    setIsListening(false);
    setIsFinishing(false);
    setInterim("");
  }, [stopMicrophone]);

  const startMicrophone = useCallback(async (socket: WebSocket) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const context = new AudioContext();
    audioRef.current = { context, stream };
    await context.audioWorklet.addModule(WORKLET_URL);
    const worklet = new AudioWorkletNode(context, "pcm-worklet");
    worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(event.data);
    };
    context.createMediaStreamSource(stream).connect(worklet);
  }, []);

  const start = useCallback(() => {
    setError(null);
    setInterim("");
    setIsListening(true);
    const socket = new WebSocket(toSocketUrl(`/join/${encodeURIComponent(token)}/live-dictation`));
    socket.binaryType = "arraybuffer";
    socketRef.current = socket;
    socket.onopen = () => {
      void getToken().then((idToken) =>
        socket.send(JSON.stringify({ authorization: `Bearer ${idToken ?? ""}` })),
      );
    };
    socket.onmessage = (event: MessageEvent<string>) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "ready") {
        startMicrophone(socket).catch(() => {
          setError(MICROPHONE_ERROR);
          socket.close();
        });
      } else if (message.type === "interim") {
        setInterim(message.text);
      } else if (message.type === "final") {
        setInterim("");
        if (message.text.trim()) onTextRef.current(message.text.trim());
      } else if (message.type === "error") {
        setError(message.message ?? "Dictation stopped. Try again.");
      }
    };
    socket.onerror = () =>
      setError("Couldn't reach the dictation service. Check the connection and try again.");
    socket.onclose = finish;
  }, [finish, startMicrophone, token]);

  /** Stops the microphone; the last words still arrive before the connection closes. */
  const stop = useCallback(() => {
    const socket = socketRef.current;
    stopMicrophone();
    if (socket?.readyState === WebSocket.OPEN) {
      setIsFinishing(true);
      socket.send(JSON.stringify({ type: "stop" }));
    } else {
      socket?.close();
    }
  }, [stopMicrophone]);

  useEffect(
    () => () => {
      stopMicrophone();
      socketRef.current?.close(); // leaving the page: the server charges what it heard
    },
    [stopMicrophone],
  );

  return { isSupported: isLiveDictationSupported(), isListening, isFinishing, interim, error, start, stop };
}
