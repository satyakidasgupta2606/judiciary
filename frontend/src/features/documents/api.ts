import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import { openFile, saveFile } from "@/shared/lib/download";
import { uploadFile } from "@/shared/lib/upload";
import type { Job } from "@/features/jobs/types";
import type {
  Document,
  DocumentPage,
  DocumentSummary,
  DocumentUpload,
  Folder,
  SummaryPrompt,
  SummaryPromptCall,
} from "./types";

const casePath = (caseId: string) => `/cases/${encodeSegment(caseId)}`;
const documentPath = (caseId: string, category: string, filename: string) =>
  `${casePath(caseId)}/documents/${encodeSegment(category)}/${encodeSegment(filename)}`;

// A long document can take the model a minute or two to summarise.
const SUMMARY_TIMEOUT_MS = 900_000; // written up section by section: parts of up to ~10,000 tokens can take minutes

export type Chunking = { chunk_size_chars: number; chunk_overlap_chars: number };

export type UploadDocumentInput = {
  file: File;
  /** Writ petitions and affidavits: who filed it — one side's parties, never both. */
  filedBy?: { side: "petitioner" | "respondent"; names: string[] } | null;
  /** Court proceedings: the judges and each side's advocates. */
  people?: {
    hearingDate: string;
    judges: string[];
    petitionerAdvocates: string[];
    respondentAdvocates: string[];
  } | null;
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
  /** Saves the PDF; nothing else runs (clean it with the scanner icon, then embed it). */
  upload: (caseId: string, category: string, input: UploadDocumentInput) =>
    uploadFile<DocumentUpload>(`${casePath(caseId)}/documents`, input.file, {
      extraFields: {
        category,
        ...(input.filedBy?.names.length
          ? { filed_by_side: input.filedBy.side, filed_by: input.filedBy.names.join("\n") }
          : {}),
        ...(input.people
          ? {
              judges: input.people.judges.join("\n"),
              petitioner_advocates: input.people.petitionerAdvocates.join("\n"),
              respondent_advocates: input.people.respondentAdvocates.join("\n"),
              ...(input.people.hearingDate ? { hearing_date: input.people.hearingDate } : {}),
            }
          : {}),
      },
      maxBytes: input.maxBytes,
      accept: ["application/pdf"],
      headers: { "Idempotency-Key": createIdempotencyKey() },
      onProgress: input.onProgress,
      signal: input.signal,
    }),
  download: (caseId: string, category: string, filename: string) =>
    saveFile(documentPath(caseId, category, filename), filename),
  /** The cleaned PDF: the text that is embedded and summarized, each page marked if a model read it. */
  downloadCleaned: (caseId: string, category: string, filename: string) =>
    saveFile(
      `${documentPath(caseId, category, filename)}/cleaned`,
      `${filename.replace(/\.pdf$/i, "")} - cleaned.pdf`,
    ),
  /** Shows the document in a new tab (downloads it if pop-ups are blocked). */
  open: (caseId: string, category: string, filename: string) =>
    openFile(documentPath(caseId, category, filename), filename),
  /** Embed (or re-embed) one stored document in a background job. */
  /** The scanner icon: check the PDF's pages and clean those that need it (a background job). */
  clean: (caseId: string, category: string, filename: string, readModelId: string | null) =>
    api.post<Job>(
      `${documentPath(caseId, category, filename)}/cleaning`,
      readModelId ? { read_model_id: readModelId } : {},
      { headers: { "Idempotency-Key": createIdempotencyKey() } },
    ),
  embed: (caseId: string, category: string, filename: string, chunking: Chunking) =>
    api.post<Job>(`${documentPath(caseId, category, filename)}/embedding`, chunking, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
  /** Summarise one document (its raw text; up to maxOutputTokens). Not saved. */
  summarize: (
    caseId: string,
    category: string,
    filename: string,
    modelId: string,
    thinkingLevel: string | null,
    signal?: AbortSignal,
  ) =>
    api.post<DocumentSummary>(
      `${documentPath(caseId, category, filename)}/summary`,
      thinkingLevel ? { model_id: modelId, thinking_level: thinkingLevel } : { model_id: modelId },
      { signal, timeoutMs: SUMMARY_TIMEOUT_MS },
    ),
  /** Change the judges and each side's advocates on a court proceeding. */
  updatePeople: (
    caseId: string,
    filename: string,
    people: {
      hearingDate: string;
      judges: string[];
      petitionerAdvocates: string[];
      respondentAdvocates: string[];
    },
  ) =>
    api.put<Document>(`${documentPath(caseId, "court-proceedings", filename)}/people`, {
      hearing_date: people.hearingDate || null,
      judges: people.judges,
      petitioner_advocates: people.petitionerAdvocates,
      respondent_advocates: people.respondentAdvocates,
    }),
  /** Change who filed a writ petition or affidavit (one side's parties; null clears it). */
  updateFiledBy: (
    caseId: string,
    category: string,
    filename: string,
    filedBy: { side: "petitioner" | "respondent"; names: string[] } | null,
  ) =>
    api.put<Document>(`${documentPath(caseId, category, filename)}/filed-by`, {
      filed_by_side: filedBy?.side ?? null,
      filed_by: filedBy?.names ?? [],
    }),
  /** Save a summary as "<document> - Summary.txt" under the document, and embed it. */
  saveSummary: (
    caseId: string,
    category: string,
    filename: string,
    input: { summary: string; modelLabel: string; thinkingLabel: string; prompt: SummaryPromptCall[] },
    chunking: Chunking,
  ) =>
    api.post<DocumentUpload>(
      `${documentPath(caseId, category, filename)}/summary/save`,
      {
        summary: input.summary,
        model_label: input.modelLabel,
        thinking_label: input.thinkingLabel,
        prompt: input.prompt,
        ...chunking,
      },
      { headers: { "Idempotency-Key": createIdempotencyKey() } },
    ),
  /** The prompt a saved summary was written with (summaries saved from Dec 11, 2026). */
  getSummaryPrompt: (caseId: string, category: string, filename: string, signal?: AbortSignal) =>
    api.get<SummaryPrompt>(`${documentPath(caseId, category, filename)}/prompt`, { signal }),
  delete: (caseId: string, category: string, filename: string) =>
    api.delete(documentPath(caseId, category, filename)),
};
