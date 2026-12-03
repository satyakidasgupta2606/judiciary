import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { metaKeys } from "@/shared/hooks/useMeta";
import { modelsApi } from "./api";
import type { ModelCreate, ModelUpdate, ThinkingLevelsUpdate } from "./types";

export const modelKeys = { all: ["models"] as const };

export function useModels() {
  return useQuery({ queryKey: modelKeys.all, queryFn: ({ signal }) => modelsApi.list(signal) });
}

/** After a change, both the admin list and everyone's model picker (meta) refresh. */
function useInvalidateModels() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: modelKeys.all }),
      queryClient.invalidateQueries({ queryKey: metaKeys.all }),
    ]);
}

export function useCreateModel() {
  const invalidate = useInvalidateModels();
  return useMutation({ mutationFn: (body: ModelCreate) => modelsApi.create(body), onSuccess: invalidate });
}

export function useUpdateThinkingLevels() {
  const invalidate = useInvalidateModels();
  return useMutation({
    mutationFn: ({ modelId, body }: { modelId: string; body: ThinkingLevelsUpdate }) =>
      modelsApi.updateThinkingLevels(modelId, body),
    onSuccess: invalidate,
  });
}

export function useDeleteModel() {
  const invalidate = useInvalidateModels();
  return useMutation({ mutationFn: (modelId: string) => modelsApi.delete(modelId), onSuccess: invalidate });
}

export function useUpdateModel() {
  const invalidate = useInvalidateModels();
  return useMutation({
    mutationFn: ({ modelId, body }: { modelId: string; body: ModelUpdate }) =>
      modelsApi.update(modelId, body),
    onSuccess: invalidate,
  });
}
