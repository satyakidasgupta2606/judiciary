import { useSyncExternalStore } from "react";

const CHIME_KEY = "judiciary.court_chime"; // "off" mutes it; anything else (or nothing): on
const CHIME_NOTES_HZ = [660, 880]; // two soft rising notes
const CHIME_NOTE_SECONDS = 0.18;
const CHIME_VOLUME = 0.08;

const listeners = new Set<() => void>();

function readIsOn(): boolean {
  try {
    return localStorage.getItem(CHIME_KEY) !== "off";
  } catch {
    return true; // storage disabled
  }
}

function setIsOn(isOn: boolean): void {
  try {
    localStorage.setItem(CHIME_KEY, isOn ? "on" : "off");
  } catch {
    /* storage disabled */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let audio: AudioContext | null = null;

/** A short, quiet two-note chime, made in the browser (no sound file). Silent if the browser
 *  blocks sound (no click on the page yet) or has no Web Audio. */
export function playChime(): void {
  if (!readIsOn()) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(() => undefined);
    const start = audio.currentTime;
    CHIME_NOTES_HZ.forEach((hz, index) => {
      const context = audio as AudioContext;
      const at = start + index * CHIME_NOTE_SECONDS;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(CHIME_VOLUME, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + CHIME_NOTE_SECONDS * 1.6);
      tone.connect(gain).connect(context.destination);
      tone.start(at);
      tone.stop(at + CHIME_NOTE_SECONDS * 1.7);
    });
  } catch {
    /* no Web Audio: the highlight still shows */
  }
}

/** The judges' chime setting, shared by every part of the page and kept in this browser. */
export function useChimeSetting(): { isOn: boolean; toggle: () => void } {
  const isOn = useSyncExternalStore(subscribe, readIsOn, () => true);
  return { isOn, toggle: () => setIsOn(!readIsOn()) };
}
