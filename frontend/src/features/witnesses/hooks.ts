import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { witnessesApi } from "./api";
import type { WitnessCreate } from "./types";

export const witnessKeys = { list: (caseId: string) => ["witnesses", caseId] as const };

export function useWitnesses(caseId: string) {
  return useQuery({
    queryKey: witnessKeys.list(caseId),
    queryFn: ({ signal }) => witnessesApi.list(caseId, signal),
  });
}

function useInvalidate(caseId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: witnessKeys.list(caseId) });
}

export function useAddWitness(caseId: string) {
  const invalidate = useInvalidate(caseId);
  return useMutation({
    mutationFn: (body: WitnessCreate) => witnessesApi.add(caseId, body),
    onSuccess: invalidate,
  });
}

export function useUpdateWitness(caseId: string) {
  const invalidate = useInvalidate(caseId);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: WitnessCreate }) => witnessesApi.update(caseId, id, body),
    onSuccess: invalidate,
  });
}

export function useDeleteWitness(caseId: string) {
  const invalidate = useInvalidate(caseId);
  return useMutation({ mutationFn: (id: string) => witnessesApi.delete(caseId, id), onSuccess: invalidate });
}
