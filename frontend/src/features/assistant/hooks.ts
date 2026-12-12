import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAbortError } from "@/shared/lib/apiError";
import { readSseJson } from "@/shared/lib/sse";
import { userKeys } from "@/features/users/hooks";
import { turnsApi } from "./api";
import type { PendingTurn, StreamEvent } from "./types";
import type { DocumentSource, MaterialMode } from "@/features/preferences/preferencesContext";

export const turnKeys = { list: (caseId: string) => ["turns", caseId] as const };

/** Newest first from the API; the page shows them oldest first. */
export function useTurns(caseId: string) {
  return useInfiniteQuery({
    queryKey: turnKeys.list(caseId),
    queryFn: ({ pageParam, signal }) => turnsApi.list(caseId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
}

export function useDeleteTurn(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (turnId: string) => turnsApi.delete(caseId, turnId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: turnKeys.list(caseId) }),
  });
}

export type AskInput = {
  question: string;
  modelId: string;
  thinkingLevel: string | null;
  categories: string[];
  chunkCount: number;
  rerankModelId: string | null;
  materialMode: MaterialMode;
  documentSource: DocumentSource;
  searchType: "similarity" | "mmr";
  mmrVariety: number;
  maxOutputTokens: number;
};

/** Streams one answer over SSE (§13). Stop, or leaving the page, aborts it. */
export function useTurnStream(caseId: string) {
  const queryClient = useQueryClient();
  const [pendingTurn, setPendingTurn] = useState<PendingTurn | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const stop = useCallback(() => controller.current?.abort(), []);
  const dismiss = useCallback(() => setPendingTurn(null), []);

  const ask = useCallback(
    async (input: AskInput) => {
      controller.current?.abort();
      const abortController = new AbortController();
      controller.current = abortController;
      const turnId = crypto.randomUUID(); // reused if this same send were retried (§10.2)
      const update = (patch: Partial<PendingTurn>) =>
        setPendingTurn((current) => (current?.id === turnId ? { ...current, ...patch } : current));
      setPendingTurn({
        id: turnId,
        question: input.question,
        answer: "",
        stage: "retrieving",
        group: null,
        sources: [],
        warnings: [],
        error: null,
      });

      try {
        const body = await turnsApi.stream(
          caseId,
          {
            turn_id: turnId,
            question: input.question,
            model_id: input.modelId,
            thinking_level: input.thinkingLevel,
            categories: input.categories,
            chunk_count: input.chunkCount,
            rerank_model_id: input.rerankModelId,
            material_mode: input.materialMode,
            document_source: input.documentSource,
            search_type: input.searchType,
            mmr_variety: input.mmrVariety,
            max_output_tokens: input.maxOutputTokens,
          },
          abortController.signal,
        );
        let answer = "";
        for await (const event of readSseJson<StreamEvent>(body)) {
          if (event.type === "status")
            update({
              stage: event.stage,
              group: event.stage === "reading" ? { done: event.group, total: event.group_count } : null,
            });
          else if (event.type === "sources") update({ sources: event.sources, warnings: event.warnings });
          else if (event.type === "token") {
            answer += event.text;
            update({ answer });
          } else if (event.type === "error") {
            update({ error: event.message, stage: "finished" });
            return;
          } else {
            // Saved on the server: from now on it is shown from the conversation list.
            await queryClient.invalidateQueries({ queryKey: turnKeys.list(caseId) });
            void queryClient.invalidateQueries({ queryKey: userKeys.usage });
            setPendingTurn((current) => (current?.id === turnId ? null : current));
            return;
          }
        }
        update({
          error: "The connection closed before the answer finished. Please try again.",
          stage: "finished",
        });
      } catch (error) {
        update({
          stage: "finished",
          error: isAbortError(error)
            ? "Stopped. This answer was not saved."
            : error instanceof Error
              ? error.message
              : "The request failed.",
        });
      } finally {
        if (controller.current === abortController) controller.current = null;
      }
    },
    [caseId, queryClient],
  );

  const isStreaming = pendingTurn !== null && pendingTurn.stage !== "finished";
  return { pendingTurn, isStreaming, ask, stop, dismiss };
}
