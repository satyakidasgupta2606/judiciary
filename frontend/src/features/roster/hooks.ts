import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rosterApi } from "./api";
import type { Hearing, HearingCreate, HearingReschedule, HearingUpdate } from "./types";

/**
 * A rescheduled hearing stays saved on its old date (the new one says where it came from)
 * but is not shown: lists hold only hearings still scheduled.
 */
const onlyScheduled = (hearings: Hearing[]) => hearings.filter((hearing) => hearing.status === "scheduled");

export const rosterKeys = {
  all: ["roster"] as const,
  month: (month: string) => ["roster", "month", month] as const,
  day: (date: string) => ["roster", "day", date] as const,
  case: (caseId: string) => ["roster", "case", caseId] as const,
};

export function useRosterMonth(month: string) {
  return useQuery({
    queryKey: rosterKeys.month(month),
    queryFn: ({ signal }) => rosterApi.listMonth(month, signal),
    select: onlyScheduled,
  });
}

export function useRosterDay(date: string) {
  return useQuery({
    queryKey: rosterKeys.day(date),
    queryFn: ({ signal }) => rosterApi.listDay(date, signal),
    select: onlyScheduled,
  });
}

export function useRosterCase(caseId: string) {
  return useQuery({
    queryKey: rosterKeys.case(caseId),
    queryFn: ({ signal }) => rosterApi.listCase(caseId, signal),
    select: onlyScheduled,
  });
}

/** Any change can touch two dates (a reschedule), so every roster query refreshes. */
function useInvalidateRoster() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: rosterKeys.all });
}

export function useScheduleHearing() {
  const invalidate = useInvalidateRoster();
  return useMutation({
    mutationFn: (body: HearingCreate) => rosterApi.schedule(body),
    onSuccess: invalidate,
  });
}

export function useUpdateHearing() {
  const invalidate = useInvalidateRoster();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: HearingUpdate }) => rosterApi.update(id, body),
    onSuccess: invalidate,
  });
}

export function useRescheduleHearing() {
  const invalidate = useInvalidateRoster();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: HearingReschedule }) => rosterApi.reschedule(id, body),
    onSuccess: invalidate,
  });
}

export function useDeleteHearing() {
  const invalidate = useInvalidateRoster();
  return useMutation({
    mutationFn: (hearingId: string) => rosterApi.delete(hearingId),
    onSuccess: invalidate,
  });
}
