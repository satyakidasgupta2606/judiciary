import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chargesApi } from "./api";
import type { ChargesUpdate } from "./types";

export const chargeKeys = { all: ["charges"] as const };

export function useCharges() {
  return useQuery({ queryKey: chargeKeys.all, queryFn: ({ signal }) => chargesApi.get(signal) });
}

export function useUpdateCharges() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ChargesUpdate) => chargesApi.update(body),
    onSuccess: (saved) => queryClient.setQueryData(chargeKeys.all, saved),
  });
}
