import type { components } from "@/shared/api/schema";
import { api, encodeSegment, sendRequest } from "@/shared/lib/api";
import { toApiError } from "@/shared/lib/apiError";
import { fetchBlob, openFile, saveFile } from "@/shared/lib/download";

export type JoinInfo = components["schemas"]["JoinInfo"];
export type CourtMessage = components["schemas"]["CourtMessage"];
export type CourtMessageCreate = components["schemas"]["CourtMessageCreate"];
export type CourtArguments = components["schemas"]["CourtArguments"];
export type CourtArgument = components["schemas"]["CourtArgument"];
export type BenchItem = components["schemas"]["BenchItem"];
export type CourtSource = components["schemas"]["CourtSource"];
/** An advocate dictating now: their words so far (pushed as they speak). */
export type Speaking = { name: string; side: "petitioner" | "respondent"; text: string; at: string };
export type BenchThread = components["schemas"]["BenchThread"];
export type AiDraft = components["schemas"]["AiDraft"];
/** An argument as sent: its text, and the recording if it was dictated. */
export type CourtArgumentCreate = { id: string; text: string; audio: Blob | null };
type RetrievalSettings = components["schemas"]["RetrievalSettingsCreate"];
type TurnPrompt = components["schemas"]["TurnPromptRead"];
type TurnPassages = components["schemas"]["TurnPassagesRead"];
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
  /** The hearing's push stream: each change as it happens (see useHearingEvents). */
  events: async (token: string, signal: AbortSignal) => {
    const response = await sendRequest(
      "GET",
      `${base(token)}/events`,
      {},
      {
        signal,
        timeoutMs: null,
        accept: "text/event-stream",
      },
    );
    if (!response.ok || !response.body) throw await toApiError(response);
    return response.body;
  },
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
  /** The prompt an AI argument was made with (the one who pressed AI, and the Lead Judge). */
  argumentPrompt: (token: string, argumentId: string, signal?: AbortSignal) =>
    api.get<TurnPrompt>(`${base(token)}/arguments/${encodeURIComponent(argumentId)}/prompt`, { signal }),
  /** Every passage its search found. */
  argumentPassages: (token: string, argumentId: string, signal?: AbortSignal) =>
    api.get<TurnPassages>(`${base(token)}/arguments/${encodeURIComponent(argumentId)}/passages`, { signal }),
  /** AI: today's order drafted for a judge to edit and save in Order. */
  draftOrder: (token: string, body: { model_id: string }) =>
    api.post<AiDraft>(`${base(token)}/order/draft`, body, { timeoutMs: ASK_TIMEOUT_MS }),
  /** The bench's questions and the replies. */
  /** Your words as you dictate an argument, shown live to the others (empty: you stopped). */
  speaking: (token: string, text: string) => api.put<undefined>(`${base(token)}/speaking`, { text }),
  bench: (token: string, signal?: AbortSignal) => api.get<BenchThread>(`${base(token)}/bench`, { signal }),
  /** What the AI judge was given for a question: its prompt, and the passages found. */
  benchPrompt: (token: string, itemId: string, signal?: AbortSignal) =>
    api.get<TurnPrompt>(`${base(token)}/bench/${encodeURIComponent(itemId)}/prompt`, { signal }),
  benchPassages: (token: string, itemId: string, signal?: AbortSignal) =>
    api.get<TurnPassages>(`${base(token)}/bench/${encodeURIComponent(itemId)}/passages`, { signal }),
  askBench: (token: string, body: { id: string; text: string; to_name: string | null }) =>
    api.post<BenchThread>(`${base(token)}/bench/questions`, body),
  askAiJudge: (token: string, body: { id: string; model_id: string; to_name: string | null }) =>
    api.post<BenchThread>(`${base(token)}/bench/questions/ai`, body, { timeoutMs: ASK_TIMEOUT_MS }),
  takeTurn: (token: string, questionId: string) =>
    api.post<BenchThread>(`${base(token)}/bench/questions/${encodeURIComponent(questionId)}/turn`, {}),
  giveUpTurn: (token: string, questionId: string) =>
    api.delete<BenchThread>(`${base(token)}/bench/questions/${encodeURIComponent(questionId)}/turn`),
  reply: (token: string, questionId: string, body: { id: string; text: string }) =>
    api.post<BenchThread>(`${base(token)}/bench/questions/${encodeURIComponent(questionId)}/replies`, body),
  /** AI: the AI answers the question for you at once (it takes and frees your turn). */
  replyAi: (token: string, questionId: string, body: { id: string; model_id: string }) =>
    api.post<BenchThread>(
      `${base(token)}/bench/questions/${encodeURIComponent(questionId)}/replies/ai`,
      body,
      {
        timeoutMs: ASK_TIMEOUT_MS,
      },
    ),
  draftReply: (token: string, questionId: string, body: { model_id: string }) =>
    api.post<AiDraft>(
      `${base(token)}/bench/questions/${encodeURIComponent(questionId)}/replies/draft`,
      body,
      {
        timeoutMs: ASK_TIMEOUT_MS,
      },
    ),
  /** The AI makes your next submission (your side, or the bench's questions), with that model. */
  argue: (token: string, body: { id: string; model_id: string }) =>
    api.post<CourtArguments>(`${base(token)}/arguments/ai`, body, { timeoutMs: ASK_TIMEOUT_MS }),
  /** An argument's recording, to play. */
  argumentAudio: (token: string, argumentId: string, signal?: AbortSignal) =>
    fetchBlob(`${base(token)}/arguments/${encodeSegment(argumentId)}/audio`, signal),
  messages: (token: string, signal?: AbortSignal) =>
    api.get<CourtMessage[]>(`${base(token)}/messages`, { signal }),
  /** Your own Retrieval settings: the AI answers your questions in this hearing with them. */
  saveRetrieval: (token: string, settings: RetrievalSettings) =>
    api.put<RetrievalSettings>(`${base(token)}/retrieval`, settings),
  ask: (token: string, body: CourtMessageCreate) =>
    api.post<CourtMessage>(`${base(token)}/messages`, body, { timeoutMs: ASK_TIMEOUT_MS }),
};

export const joinKeys = {
  info: (token: string) => ["join", token] as const,
  folders: (token: string) => ["join", token, "folders"] as const,
  documents: (token: string, category: string) => ["join", token, "documents", category] as const,
  messages: (token: string) => ["join", token, "messages"] as const,
  arguments: (token: string) => ["join", token, "arguments"] as const,
  bench: (token: string) => ["join", token, "bench"] as const,
  /** Who is dictating an argument now, and their words so far (pushed only; never fetched). */
  speaking: (token: string) => ["join", token, "speaking"] as const,
};
