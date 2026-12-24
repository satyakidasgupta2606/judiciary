import type { PhotoChoice } from "@/shared/lib/photo";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { judgesApi } from "./api";
import type { JudgeCreate } from "./types";

export const judgeKeys = { all: ["judges"] as const };

export function useJudges() {
  return useQuery({ queryKey: judgeKeys.all, queryFn: ({ signal }) => judgesApi.list(signal) });
}

function useInvalidateJudges() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: judgeKeys.all });
}

export function useAddJudge() {
  const invalidate = useInvalidateJudges();
  return useMutation({ mutationFn: (body: JudgeCreate) => judgesApi.add(body), onSuccess: invalidate });
}

export function useUpdateJudge() {
  const invalidate = useInvalidateJudges();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: JudgeCreate }) => judgesApi.update(id, body),
    onSuccess: invalidate,
  });
}

/** Saves the photo chosen in the form (after the judge is added or saved). */
export function useSaveJudgePhoto() {
  const invalidate = useInvalidateJudges();
  return useMutation({
    mutationFn: ({ id, choice }: { id: string; choice: PhotoChoice }) =>
      choice.kind === "new"
        ? judgesApi.setPhoto(id, choice.file)
        : choice.kind === "remove"
          ? judgesApi.deletePhoto(id)
          : Promise.resolve(null),
    onSuccess: invalidate,
  });
}

export function useDeleteJudge() {
  const invalidate = useInvalidateJudges();
  return useMutation({ mutationFn: (judgeId: string) => judgesApi.delete(judgeId), onSuccess: invalidate });
}
