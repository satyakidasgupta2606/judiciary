import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { casesApi } from "./api";
import type { Case, CaseCreate, CaseUpdate } from "./types";

export const caseKeys = {
  all: ["cases"] as const,
  list: (query: string) => ["cases", "list", query] as const,
  detail: (caseId: string) => ["cases", "detail", caseId] as const,
};

export function useCases(query: string, { isEnabled = true }: { isEnabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: caseKeys.list(query),
    queryFn: ({ pageParam, signal }) => casesApi.list(query, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: isEnabled,
  });
}

export function useCase(caseId: string, { isEnabled = true }: { isEnabled?: boolean } = {}) {
  return useQuery({
    queryKey: caseKeys.detail(caseId),
    queryFn: ({ signal }) => casesApi.get(caseId, signal),
    enabled: isEnabled,
  });
}

export function useCreateCase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CaseCreate) => casesApi.create(body),
    onSuccess: (saved) => {
      queryClient.setQueryData(caseKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
    },
  });
}

export function useUpdateCase(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CaseUpdate) => casesApi.update(caseId, body),
    onSuccess: (saved) => {
      queryClient.setQueryData(caseKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
    },
  });
}

/** The case loaded by CaseLayout, for its section pages. */
export function useActiveCase() {
  return useOutletContext<Case>();
}
