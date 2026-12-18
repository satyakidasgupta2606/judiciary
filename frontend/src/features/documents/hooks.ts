import { useChunking, usePreferences } from "@/features/preferences/hooks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { documentsApi, foldersApi, type UploadDocumentInput } from "./api";
import type { Document, Folder } from "./types";

export const documentKeys = {
  all: (caseId: string) => ["documents", caseId] as const,
  list: (caseId: string, category: string) => ["documents", caseId, category] as const,
};

export const folderKeys = { list: (caseId: string) => ["folders", caseId] as const };

/** The case's folders: built-in ones first (Orders … Judgement), then its own, by name. */
export function useFolders(caseId: string) {
  return useQuery({
    queryKey: folderKeys.list(caseId),
    queryFn: ({ signal }) => foldersApi.list(caseId, signal),
    staleTime: 5 * 60_000,
  });
}

/** Label for a folder name, falling back to the name while folders load. */
export function useFolderLabel(caseId: string) {
  const folders = useFolders(caseId);
  const labels = new Map((folders.data ?? []).map((folder) => [folder.name, folder.label]));
  return (name: string) => labels.get(name) ?? name;
}

export function useCreateFolder(caseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => foldersApi.create(caseId, name),
    onSuccess: (folder) =>
      queryClient.setQueryData<Folder[]>(folderKeys.list(caseId), (current) =>
        current?.some((item) => item.name === folder.name) ? current : [...(current ?? []), folder],
      ),
  });
}

export const isEmbedding = (document: Document) =>
  document.embedding_status === "queued" ||
  document.embedding_status === "embedding" ||
  document.cleaning_status === "cleaning";

/** One category's documents; polls while any of them is being cleaned or embedded. */
export function useDocuments(caseId: string, category: string) {
  return useQuery({
    queryKey: documentKeys.list(caseId, category),
    queryFn: ({ signal }) => documentsApi.list(caseId, category, signal),
    select: (page) => page.items,
    // Every 5 s: each refresh reads every document of the folder from Firestore (its free
    // plan allows 50,000 reads a day), and a cleaning or embedding runs for minutes.
    refetchInterval: (query) => (query.state.data?.items.some(isEmbedding) ? 5000 : false),
  });
}

/** Invalidates everything that lists documents (Documents, Embed / Manage, judgements). */
export function useInvalidateDocuments(caseId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: documentKeys.all(caseId) });
    void queryClient.invalidateQueries({ queryKey: ["embeddings", caseId] });
    void queryClient.invalidateQueries({ queryKey: ["judgements", caseId] });
  };
}

export function useUploadDocument(caseId: string, category: string) {
  const invalidate = useInvalidateDocuments(caseId);
  return useMutation({
    mutationFn: (input: UploadDocumentInput) => documentsApi.upload(caseId, category, input),
    onSuccess: invalidate,
  });
}

/** The scanner icon: clean a PDF with the Read Pages model chosen in Chunking settings. */
export function useCleanDocument(caseId: string) {
  const invalidate = useInvalidateDocuments(caseId);
  const { readModelId } = usePreferences();
  return useMutation({
    mutationFn: ({ category, filename }: { category: string; filename: string }) =>
      documentsApi.clean(caseId, category, filename, readModelId),
    onSuccess: invalidate,
  });
}

export function useEmbedDocument(caseId: string) {
  const invalidate = useInvalidateDocuments(caseId);
  const chunking = useChunking();
  return useMutation({
    mutationFn: ({ category, filename }: { category: string; filename: string }) =>
      documentsApi.embed(caseId, category, filename, chunking),
    onSuccess: invalidate,
  });
}

export function useDeleteDocument(caseId: string) {
  const invalidate = useInvalidateDocuments(caseId);
  return useMutation({
    mutationFn: ({ category, filename }: { category: string; filename: string }) =>
      documentsApi.delete(caseId, category, filename),
    onSuccess: invalidate,
  });
}
