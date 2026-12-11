import { useQuery } from "@tanstack/react-query";
import { courtRoomApi } from "./api";

/** How often an open hearing checks who has joined (advocates join from their own devices). */
const ATTENDANCE_REFRESH_MS = 10_000;

export const courtRoomKeys = {
  today: ["court-room", "today"] as const,
  hearing: (hearingId: string) => ["court-room", "hearing", hearingId] as const,
};

export function useCourtRoomToday() {
  return useQuery({ queryKey: courtRoomKeys.today, queryFn: ({ signal }) => courtRoomApi.today(signal) });
}

export function useCourtRoomHearing(hearingId: string | null) {
  return useQuery({
    queryKey: courtRoomKeys.hearing(hearingId ?? ""),
    queryFn: ({ signal }) => courtRoomApi.hearing(hearingId ?? "", signal),
    enabled: hearingId !== null,
    refetchInterval: ATTENDANCE_REFRESH_MS,
  });
}
