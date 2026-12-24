import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  joinApi,
  joinKeys,
  type CourtArgument,
  type CourtArguments,
  type CourtMessage,
  type JoinInfo,
  type BenchItem,
  type BenchThread,
  type Speaking,
} from "@/features/join/api";
import { readSseJson } from "@/shared/lib/sse";
import { courtRoomKeys } from "./hooks";
import { emitLiveEvent, PAGE_PEER_ID, type LiveEvent } from "./liveBus";
import type { Attendee, CourtRoomHearing, CrossExam, Floor } from "./types";

/** What the server pushes (app/services/hearing_events.py; not in the OpenAPI schema). */
export type HearingEvent =
  | LiveEvent
  | { type: "message"; message: CourtMessage }
  | { type: "argument"; argument: CourtArgument }
  | { type: "attendance"; attendance: Attendee[] }
  | { type: "ended"; ended_at: string; record_filename: string | null }
  | { type: "floor"; floor: Floor | null }
  | { type: "cross_exam"; cross_exam: CrossExam | null }
  | { type: "bench"; item: BenchItem }
  | {
      type: "speaking";
      name: string;
      side: Speaking["side"] | null;
      text: string | null;
      at: string | null;
      is_ai?: boolean;
      model_label?: string | null;
    };

/** Waits before reconnecting a dropped stream: 2 s, then longer, up to 30 s. */
const RECONNECT_MS = [2_000, 5_000, 10_000, 30_000];

const byTime = <T extends { created_at: string }>(items: T[]) =>
  [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));

function upsert<T extends { id: string; created_at: string }>(
  items: T[] | undefined,
  item: T,
): T[] | undefined {
  if (!items) return items;
  return byTime([...items.filter((existing) => existing.id !== item.id), item]);
}

/**
 * Keeps an open hearing up to date by push, not by asking every few seconds: one stream from
 * the server brings each new message and answer, argument, joining and the end of the hearing,
 * and they are written straight into the page's data. After a dropped connection it reconnects
 * and reloads the hearing once, so nothing is missed. `hearingId`: the Lead Judge's Court Room
 * view, whose attendance is kept up to date too.
 */
export function useHearingEvents(
  token: string | null,
  { hearingId = null as string | null, isEnded = false } = {},
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!token || isEnded) return;
    const controller = new AbortController();
    const isStopped = () => controller.signal.aborted; // the page closed (read afresh each time)
    let attempt = 0;

    const reloading = new Set<string>();
    /** Something pushed while its list (the conversation, the bench's questions) is still
     * loading: the list on its way may predate it, so drop that load and load it again (an
     * in-flight first load isn't restarted by invalidating it). Once per burst. */
    function reload(queryKey: readonly unknown[]) {
      const name = JSON.stringify(queryKey);
      if (reloading.has(name)) return;
      reloading.add(name);
      const filters = { queryKey, exact: true };
      void queryClient
        .cancelQueries(filters)
        .then(() => queryClient.refetchQueries(filters))
        .finally(() => reloading.delete(name));
    }

    function apply(event: HearingEvent) {
      if (!token) return;
      switch (event.type) {
        case "rtc_peer":
        case "rtc_leave":
        case "rtc_signal":
        case "voice":
          emitLiveEvent(token, event);
          break;
        case "message":
          if (queryClient.getQueryData(joinKeys.messages(token)) === undefined) {
            reload(joinKeys.messages(token));
            break;
          }
          queryClient.setQueryData<CourtMessage[]>(joinKeys.messages(token), (messages) =>
            upsert(messages, event.message),
          );
          break;
        case "bench":
          if (queryClient.getQueryData(joinKeys.bench(token)) === undefined) {
            reload(joinKeys.bench(token));
            break;
          }
          queryClient.setQueryData<BenchThread>(joinKeys.bench(token), (current) =>
            current ? { ...current, items: upsert(current.items, event.item) ?? current.items } : current,
          );
          break;
        case "argument":
          queryClient.setQueryData<CourtArguments>(joinKeys.arguments(token), (current) =>
            current ? { ...current, items: upsert(current.items, event.argument) ?? current.items } : current,
          );
          break;
        case "attendance":
          queryClient.setQueryData<JoinInfo>(joinKeys.info(token), (info) =>
            info
              ? {
                  ...info,
                  joined: event.attendance.map((attendee) => attendee.name),
                  attendance: event.attendance,
                }
              : info,
          );
          if (hearingId)
            queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearingId), (hearing) =>
              hearing ? { ...hearing, attendance: event.attendance } : hearing,
            );
          break;
        case "ended":
          queryClient.setQueryData<JoinInfo>(joinKeys.info(token), (info) =>
            info ? { ...info, ended_at: event.ended_at } : info,
          );
          queryClient.setQueryData<CourtArguments>(joinKeys.arguments(token), (current) =>
            current
              ? { ...current, ended_at: event.ended_at, record_filename: event.record_filename }
              : current,
          );
          if (hearingId)
            queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearingId), (hearing) =>
              hearing ? { ...hearing, ended_at: event.ended_at } : hearing,
            );
          break;
        case "cross_exam":
          queryClient.setQueryData<JoinInfo>(joinKeys.info(token), (info) =>
            info ? { ...info, cross_exam: event.cross_exam } : info,
          );
          if (hearingId)
            queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearingId), (hearing) => {
              if (!hearing) return hearing;
              // The push leaves out the witness's link; the Lead Judge keeps theirs.
              const link =
                hearing.cross_exam && hearing.cross_exam.id === event.cross_exam?.id
                  ? hearing.cross_exam.witness_link_token
                  : null;
              return {
                ...hearing,
                cross_exam: event.cross_exam
                  ? { ...event.cross_exam, witness_link_token: link ?? null }
                  : null,
              };
            });
          break;
        case "floor":
          queryClient.setQueryData<JoinInfo>(joinKeys.info(token), (info) =>
            info ? { ...info, floor: event.floor } : info,
          );
          if (hearingId)
            queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearingId), (hearing) =>
              hearing ? { ...hearing, floor: event.floor } : hearing,
            );
          break;
        case "hello":
          // (Re)connected: whoever is speaking now follows the hello; forget the rest.
          queryClient.setQueryData<Record<string, Speaking>>(joinKeys.speaking(token), {});
          emitLiveEvent(token, event); // whoever is on audio/video goes on again
          break;
        case "speaking":
          queryClient.setQueryData<Record<string, Speaking>>(joinKeys.speaking(token), (current = {}) => {
            const others = Object.fromEntries(
              Object.entries(current).filter(([name]) => name !== event.name),
            );
            return event.text && event.side && event.at
              ? {
                  ...others,
                  [event.name]: {
                    name: event.name,
                    side: event.side,
                    text: event.text,
                    at: event.at,
                    is_ai: event.is_ai ?? false,
                    model_label: event.model_label ?? null,
                  },
                }
              : others;
          });
          break;
      }
    }

    async function run() {
      while (!isStopped()) {
        try {
          const body = await joinApi.events(token as string, controller.signal, PAGE_PEER_ID);
          if (attempt > 0) {
            // Back after a break: reload once, for anything pushed while away.
            void queryClient.invalidateQueries({ queryKey: joinKeys.info(token as string) });
            if (hearingId) void queryClient.invalidateQueries({ queryKey: courtRoomKeys.hearing(hearingId) });
          }
          attempt = 0;
          for await (const event of readSseJson<HearingEvent>(body)) apply(event);
        } catch {
          if (isStopped()) return;
        }
        const wait = RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)];
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }

    void run();
    return () => controller.abort();
  }, [token, hearingId, isEnded, queryClient]);
}
