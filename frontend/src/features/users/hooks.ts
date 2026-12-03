import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usersApi } from "./api";
import type { ProfileUpdate } from "./types";

export const userKeys = {
  me: ["me"] as const,
  usage: ["me", "usage"] as const,
};

export function useMe() {
  return useQuery({ queryKey: userKeys.me, queryFn: ({ signal }) => usersApi.getMe(signal), retry: false });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileUpdate) => usersApi.updateProfile(body),
    onSuccess: (user) => queryClient.setQueryData(userKeys.me, user),
  });
}

export function useUsage() {
  return useQuery({ queryKey: userKeys.usage, queryFn: ({ signal }) => usersApi.getUsage(signal) });
}

export function useDeleteUsage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: usersApi.deleteUsage,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.usage }),
  });
}
