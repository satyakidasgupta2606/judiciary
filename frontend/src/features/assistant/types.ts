import type { components } from "@/shared/api/schema";

export type Turn = components["schemas"]["TurnRead"];
export type TurnCreate = components["schemas"]["TurnCreate"];
export type TurnPage = components["schemas"]["Page_TurnRead_"];
export type Source = components["schemas"]["SourceRead"];
export type TurnPrompt = components["schemas"]["TurnPromptRead"];
export type TurnPassages = components["schemas"]["TurnPassagesRead"];
export type Material = components["schemas"]["MaterialRead"];

/** A retrieved passage as sent in the stream (a saved turn keeps only its Source reference). */
export type StreamSource = Source & { text: string };

/** Server-sent events from POST /cases/{case_id}/turns/stream (one JSON object per frame).
 *  SSE frames are not part of the OpenAPI schema, so this union mirrors app/services/chat.py. */
export type StreamEvent =
  | { type: "status"; stage: "retrieving" | "generating" }
  | { type: "status"; stage: "reading"; group: number; group_count: number }
  | { type: "sources"; sources: StreamSource[]; warnings: string[] }
  | { type: "token"; text: string }
  | { type: "done"; turn: Turn; output_limit_tokens: number | null }
  | { type: "error"; code: string; message: string };

export type StreamStage = "retrieving" | "reading" | "generating" | "finished";

export type PendingTurn = {
  id: string;
  question: string;
  answer: string;
  stage: StreamStage;
  /** Whole documents: the group being read ("Reading group 3 of 35…"). */
  group: { done: number; total: number } | null;
  sources: StreamSource[];
  warnings: string[];
  error: string | null;
};
