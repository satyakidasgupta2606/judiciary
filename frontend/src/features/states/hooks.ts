import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { statesApi } from "./api";

export const stateKeys = { all: ["states"] as const };

/** Master -> States: India's states and union territories to start with. */
export function useStates() {
  return useQuery({ queryKey: stateKeys.all, queryFn: ({ signal }) => statesApi.list(signal) });
}

export function useAddState() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => statesApi.add(name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: stateKeys.all }),
  });
}

export function useDeleteState() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (stateId: string) => statesApi.delete(stateId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: stateKeys.all }),
  });
}
