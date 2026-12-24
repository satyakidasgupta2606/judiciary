import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { courtRoomApi } from "./api";

export const courtRoomKeys = {
  today: ["court-room", "today"] as const,
  previous: ["court-room", "previous"] as const,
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
    // No polling: who joins is pushed (useHearingEvents).
  });
}

export function useCourtRoomPrevious() {
  return useQuery({
    queryKey: courtRoomKeys.previous,
    queryFn: ({ signal }) => courtRoomApi.previous(signal),
  });
}

/** The Lead Judge ends an earlier hearing: its arguments go into Court Proceedings. */
export function useEndPreviousHearing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (hearingId: string) => courtRoomApi.end(hearingId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: courtRoomKeys.previous }),
  });
}
