import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lawyersApi } from "./api";
import type { LawyerCreate } from "./types";

export const lawyerKeys = { all: ["lawyers"] as const };

/** Master -> Advocates: their names fill a case's lawyer dropdowns. */
export function useLawyers() {
  return useQuery({ queryKey: lawyerKeys.all, queryFn: ({ signal }) => lawyersApi.list(signal) });
}

export function useAddLawyer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: LawyerCreate) => lawyersApi.add(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: lawyerKeys.all }),
  });
}

export function useUpdateLawyer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LawyerCreate }) => lawyersApi.update(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: lawyerKeys.all }),
  });
}

export function useDeleteLawyer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (lawyerId: string) => lawyersApi.delete(lawyerId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: lawyerKeys.all }),
  });
}

/** Set (a File) or remove (null) an advocate's photo. */
export function useLawyerPhoto(lawyerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (photo: File | null) =>
      photo ? lawyersApi.setPhoto(lawyerId, photo) : lawyersApi.deletePhoto(lawyerId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: lawyerKeys.all }),
  });
}
