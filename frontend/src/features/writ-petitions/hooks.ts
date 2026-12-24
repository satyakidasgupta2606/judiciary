import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { jobKeys } from "@/features/jobs/hooks";
import { writPetitionsApi } from "./api";
import type { WritPetitionCreate } from "./types";

export const writPetitionKeys = {
  prompts: ["writ-petition-prompts"] as const,
  all: (caseId: string) => ["writ-petitions", caseId] as const,
  search: (caseId: string, query: string) => ["writ-petitions", caseId, "search", query] as const,
  detail: (caseId: string, petitionId: string) => ["writ-petitions", caseId, "detail", petitionId] as const,
};

export function useWritPrompts() {
  return useQuery({
    queryKey: writPetitionKeys.prompts,
    queryFn: ({ signal }) => writPetitionsApi.prompts(signal),
    staleTime: Infinity,
  });
}

export function useWritPetitions(caseId: string | null, query: string) {
  return useQuery({
    queryKey: writPetitionKeys.search(caseId ?? "", query),
    queryFn: ({ signal }) => writPetitionsApi.search(caseId ?? "", query, signal),
    enabled: Boolean(caseId),
    placeholderData: keepPreviousData,
  });
}

export function useWritPetition(caseId: string, petitionId: string | null) {
  return useQuery({
    queryKey: writPetitionKeys.detail(caseId, petitionId ?? ""),
    queryFn: ({ signal }) => writPetitionsApi.get(caseId, petitionId ?? "", signal),
    enabled: Boolean(petitionId),
  });
}

export function useCreateWritPetition() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ caseId, body }: { caseId: string; body: WritPetitionCreate }) =>
      writPetitionsApi.create(caseId, body),
    onSuccess: (job) => queryClient.setQueryData(jobKeys.detail(job.id), job),
  });
}

export function useDeleteWritPetition(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (petitionId: string) => writPetitionsApi.delete(caseId, petitionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: writPetitionKeys.all(caseId) });
      void queryClient.invalidateQueries({ queryKey: ["documents", caseId] });
    },
  });
}
