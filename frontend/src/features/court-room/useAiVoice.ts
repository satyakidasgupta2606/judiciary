import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveEvents, type LiveEvent } from "./liveBus";

const VOICE_KEY = "judiciary.ai_voice"; // "off": the AI advocate's voice muted in this browser
const LEVEL_FPS = 15; // how often the speaking picture follows the voice's loudness

/** The AI advocate speaking now: for whom, with which model, and how loud this instant (0–1). */
export type AiVoice = {
  voiceId: string;
  name: string;
  side: "petitioner" | "respondent";
  modelLabel: string;
  level: number;
  failed: string | null;
};

type Playing = {
  info: AiVoice;
  analyser: AnalyserNode | null; // null: this browser plays no sound (no Web Audio)
  playUntil: number; // AudioContext time the last piece queued ends
  isDone: boolean; // the server said ended (or failed)
};

function readIsOn(): boolean {
  try {
    return localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

/** 16-bit little-endian mono PCM, base64, to samples. */
function toSamples(base64: string): Float32Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(new ArrayBuffer((bytes.length / 2) * 4));
  for (let index = 0; index < samples.length; index += 1)
    samples[index] = view.getInt16(index * 2, true) / 32768;
  return samples;
}

/**
 * The AI advocate's voice, pushed in half-second pieces as Gemini Live reads the AI's words: each
 * piece is queued to play right after the previous one. Also how loud it is now, for the
 * speaking picture. Everyone with the hearing open hears it, unless they turn it off here.
 */
export function useAiVoice(token: string) {
  const [voices, setVoices] = useState<AiVoice[]>([]);
  const [isOn, setIsOn] = useState(readIsOn);
  const [isTapNeeded, setIsTapNeeded] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const output = useRef<GainNode | null>(null);
  const playing = useRef(new Map<string, Playing>());

  const context = useCallback((): AudioContext | null => {
    if (audio.current) return audio.current;
    if (typeof AudioContext === "undefined") return null;
    audio.current = new AudioContext();
    output.current = audio.current.createGain();
    output.current.gain.value = readIsOn() ? 1 : 0;
    output.current.connect(audio.current.destination);
    return audio.current;
  }, []);

  const publish = useCallback(() => {
    setVoices([...playing.current.values()].map((item) => ({ ...item.info })));
  }, []);

  useLiveEvents(token, (event: LiveEvent) => {
    if (event.type !== "voice") return;
    const ctx = context();
    let item = playing.current.get(event.voice_id);
    if (!item) {
      const analyser = ctx && output.current ? ctx.createAnalyser() : null;
      if (analyser && output.current) {
        analyser.fftSize = 512;
        analyser.connect(output.current);
      }
      item = {
        info: {
          voiceId: event.voice_id,
          name: event.name,
          side: event.side,
          modelLabel: event.model_label ?? "",
          level: 0,
          failed: null,
        },
        analyser,
        playUntil: 0,
        isDone: false,
      };
      playing.current.set(event.voice_id, item);
    }
    if (event.status === "audio" && event.audio && ctx && item.analyser) {
      if (ctx.state === "suspended") {
        // The browser keeps sound off until the page is clicked: try, else offer a button.
        void ctx.resume().then(
          () => setIsTapNeeded(false),
          () => setIsTapNeeded(true),
        );
        setIsTapNeeded(true);
      }
      const samples = toSamples(event.audio);
      const buffer = ctx.createBuffer(1, samples.length, event.rate ?? 24_000);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(item.analyser);
      const at = Math.max(ctx.currentTime + 0.05, item.playUntil);
      source.start(at);
      item.playUntil = at + buffer.duration;
    } else if (event.status === "ended") {
      item.isDone = true;
    } else if (event.status === "failed") {
      item.isDone = true;
      item.info.failed = event.message ?? "The AI's voice stopped.";
    }
    publish();
  });

  // Follow each voice's loudness; drop a voice once it has finished playing.
  useEffect(() => {
    let frame = 0;
    let last = 0;
    const samples = new Uint8Array(512);
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 1000 / LEVEL_FPS || !playing.current.size) return;
      last = now;
      const time = audio.current?.currentTime ?? 0;
      let hasChanged = false;
      for (const [voiceId, item] of playing.current) {
        if (item.isDone && time >= item.playUntil + 0.3) {
          playing.current.delete(voiceId);
          hasChanged = true;
          continue;
        }
        if (!item.analyser) continue;
        item.analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const value of samples) sum += ((value - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 4);
        if (Math.abs(level - item.info.level) > 0.04) {
          item.info.level = level;
          hasChanged = true;
        }
      }
      if (hasChanged) publish();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [publish]);

  useEffect(
    () => () => {
      void audio.current?.close().catch(() => undefined);
      audio.current = null;
    },
    [],
  );

  const toggle = useCallback(() => {
    const isNowOn = !readIsOn();
    try {
      localStorage.setItem(VOICE_KEY, isNowOn ? "on" : "off");
    } catch {
      /* storage disabled */
    }
    if (output.current) output.current.gain.value = isNowOn ? 1 : 0;
    setIsOn(isNowOn);
  }, []);

  const resume = useCallback(() => {
    void context()
      ?.resume()
      .then(() => setIsTapNeeded(false))
      .catch(() => undefined);
  }, [context]);

  return { voices, isOn, toggle, isTapNeeded, resume };
}
