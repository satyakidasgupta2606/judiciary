import { useMutation, useQueryClient } from "@tanstack/react-query";
import { documentKeys } from "@/features/documents/hooks";
import { useChunking } from "@/features/preferences/hooks";
import { userKeys } from "@/features/users/hooks";
import { proceedingsApi } from "./api";
import type { TranscriptCreate } from "./types";

export function useTranscribe(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recording,
      maxBytes,
      hasSpeakers,
      filename,
    }: {
      recording: Blob;
      maxBytes: number;
      hasSpeakers: boolean;
      filename?: string;
    }) => proceedingsApi.transcribe(caseId, recording, maxBytes, hasSpeakers, filename),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.usage }),
  });
}

export function useCreateTranscript(caseId: string) {
  const queryClient = useQueryClient();
  const chunking = useChunking();
  return useMutation({
    mutationFn: (body: TranscriptCreate) => proceedingsApi.createTranscript(caseId, { ...body, ...chunking }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: documentKeys.all(caseId) }),
  });
}
