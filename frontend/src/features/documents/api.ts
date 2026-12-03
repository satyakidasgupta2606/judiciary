import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import { saveFile } from "@/shared/lib/download";
import { uploadFile } from "@/shared/lib/upload";
import type { Job } from "@/features/jobs/types";
import type { DocumentPage, DocumentUpload, Folder } from "./types";

const casePath = (caseId: string) => `/cases/${encodeSegment(caseId)}`;
const documentPath = (caseId: string, category: string, filename: string) =>
  `${casePath(caseId)}/documents/${encodeSegment(category)}/${encodeSegment(filename)}`;

export type Chunking = { chunk_size_chars: number; chunk_overlap_chars: number };

export type UploadDocumentInput = {
  file: File;
  maxBytes: number;
  onProgress: (percent: number) => void;
  signal: AbortSignal;
};

export const foldersApi = {
  list: (caseId: string, signal?: AbortSignal) =>
    api.get<Folder[]>(`${casePath(caseId)}/folders`, { signal }),
  create: (caseId: string, name: string) => api.post<Folder>(`${casePath(caseId)}/folders`, { name }),
};

export const documentsApi = {
  list: (caseId: string, category: string, signal?: AbortSignal) =>
    api.get<DocumentPage>(`${casePath(caseId)}/documents?category=${encodeSegment(category)}`, { signal }),
  upload: (caseId: string, category: string, input: UploadDocumentInput, chunking: Chunking) =>
    uploadFile<DocumentUpload>(`${casePath(caseId)}/documents`, input.file, {
      extraFields: {
        category,
        chunk_size_chars: String(chunking.chunk_size_chars),
        chunk_overlap_chars: String(chunking.chunk_overlap_chars),
      },
      maxBytes: input.maxBytes,
      accept: ["application/pdf"],
      headers: { "Idempotency-Key": createIdempotencyKey() },
      onProgress: input.onProgress,
      signal: input.signal,
    }),
  download: (caseId: string, category: string, filename: string) =>
    saveFile(documentPath(caseId, category, filename), filename),
  /** Embed (or re-embed) one stored document in a background job. */
  embed: (caseId: string, category: string, filename: string, chunking: Chunking) =>
    api.post<Job>(`${documentPath(caseId, category, filename)}/embedding`, chunking, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
  delete: (caseId: string, category: string, filename: string) =>
    api.delete(documentPath(caseId, category, filename)),
};
