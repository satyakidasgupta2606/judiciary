import { useEffect, useRef } from "react";
import type { RtcPeer } from "@/features/join/api";

/** This page's id for live audio/video (one per page load: two tabs are two pages). */
export const PAGE_PEER_ID: string = crypto.randomUUID();

/** Pushed events for live audio/video and the AI advocate's voice: not page data, so they go to
 *  whoever listens (useLiveEvents) instead of the query cache. "hello": the push stream has
 *  (re)connected, so whoever is on audio/video goes on again. */
export type LiveEvent =
  | { type: "hello" }
  | { type: "rtc_peer"; peer: RtcPeer }
  | { type: "rtc_leave"; peer_id: string }
  | {
      type: "rtc_signal";
      from_peer: string;
      description?: { type: string; sdp: string } | null;
      candidate?: Record<string, string | number | null> | null;
    }
  | {
      type: "voice";
      voice_id: string;
      name: string;
      side: "petitioner" | "respondent";
      status: "started" | "audio" | "ended" | "failed";
      model_label?: string;
      seq?: number;
      rate?: number;
      audio?: string;
      seconds?: number;
      message?: string;
    };

const listeners = new Map<string, Set<(event: LiveEvent) => void>>();

export function emitLiveEvent(token: string, event: LiveEvent): void {
  listeners.get(token)?.forEach((listener) => listener(event));
}

/** Calls `onEvent` (the latest one given) for each live event of this hearing. */
export function useLiveEvents(token: string, onEvent: (event: LiveEvent) => void): void {
  const latest = useRef(onEvent);
  latest.current = onEvent;
  useEffect(() => {
    const listener = (event: LiveEvent) => latest.current(event);
    const set = listeners.get(token) ?? new Set();
    set.add(listener);
    listeners.set(token, set);
    return () => {
      set.delete(listener);
      if (!set.size) listeners.delete(token);
    };
  }, [token]);
}
