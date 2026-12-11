import type { components } from "@/shared/api/schema";
import { api, encodeSegment } from "@/shared/lib/api";
import { fetchBlob, openFile, saveFile } from "@/shared/lib/download";

export type JoinInfo = components["schemas"]["JoinInfo"];
export type CourtMessage = components["schemas"]["CourtMessage"];
export type CourtMessageCreate = components["schemas"]["CourtMessageCreate"];
export type CourtArguments = components["schemas"]["CourtArguments"];
export type CourtArgument = components["schemas"]["CourtArgument"];
/** An argument as sent: its text, and the recording if it was dictated. */
export type CourtArgumentCreate = { id: string; text: string; audio: Blob | null };
type Folder = components["schemas"]["FolderRead"];
type DocumentRead = components["schemas"]["DocumentRead"];

/** How long one question may take: the request waits while the AI reads and answers. */
const ASK_TIMEOUT_MS = 180_000;

const base = (token: string) => `/join/${encodeSegment(token)}`;
const documentPath = (token: string, category: string, filename: string) =>
  `${base(token)}/documents/${encodeSegment(category)}/${encodeSegment(filename)}`;

/** The hearing page (sign-in; let in by email as a bench judge or an advocate on the case). */
export const joinApi = {
  info: (token: string, signal?: AbortSignal) => api.get<JoinInfo>(base(token), { signal }),
  join: (token: string) => api.post<JoinInfo>(base(token), {}),
  folders: (token: string, signal?: AbortSignal) => api.get<Folder[]>(`${base(token)}/folders`, { signal }),
  documents: (token: string, category: string, signal?: AbortSignal) =>
    api.get<DocumentRead[]>(`${base(token)}/documents?category=${encodeURIComponent(category)}`, { signal }),
  open: (token: string, category: string, filename: string) =>
    openFile(documentPath(token, category, filename), filename),
  download: (token: string, category: string, filename: string) =>
    saveFile(documentPath(token, category, filename), filename),
  arguments: (token: string, signal?: AbortSignal) =>
    api.get<CourtArguments>(`${base(token)}/arguments`, { signal }),
  addArgument: (token: string, { id, text, audio }: CourtArgumentCreate) => {
    const form = new FormData();
    form.append("id", id);
    form.append("text", text);
    if (audio) form.append("audio", audio, `argument.${audio.type.includes("mp4") ? "m4a" : "webm"}`);
    return api.postForm<CourtArguments>(`${base(token)}/arguments`, form, { timeoutMs: ASK_TIMEOUT_MS });
  },
  /** An argument's recording, to play. */
  argumentAudio: (token: string, argumentId: string, signal?: AbortSignal) =>
    fetchBlob(`${base(token)}/arguments/${encodeSegment(argumentId)}/audio`, signal),
  messages: (token: string, signal?: AbortSignal) =>
    api.get<CourtMessage[]>(`${base(token)}/messages`, { signal }),
  ask: (token: string, body: CourtMessageCreate) =>
    api.post<CourtMessage>(`${base(token)}/messages`, body, { timeoutMs: ASK_TIMEOUT_MS }),
};

export const joinKeys = {
  info: (token: string) => ["join", token] as const,
  folders: (token: string) => ["join", token, "folders"] as const,
  documents: (token: string, category: string) => ["join", token, "documents", category] as const,
  messages: (token: string) => ["join", token, "messages"] as const,
  arguments: (token: string) => ["join", token, "arguments"] as const,
};
