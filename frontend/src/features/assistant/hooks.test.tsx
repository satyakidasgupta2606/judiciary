import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createTestQueryClient, createWrapper } from "@/test/render";
import { API, server } from "@/test/server";
import { useTurnStream } from "./hooks";

const encoder = new TextEncoder();
const toFrame = (event: unknown) => encoder.encode(`data: ${JSON.stringify(event)}\n\n`);

function streamResponse(events: unknown[]) {
  return new HttpResponse(
    new ReadableStream({
      start(controller) {
        for (const event of events) controller.enqueue(toFrame(event));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

const ASK_INPUT = {
  question: "Draft an order",
  modelId: "gemini-2.5-flash-lite",
  thinkingLevel: "Low",
  categories: ["orders"],
  chunkCount: 8,
  rerankModelId: "gemini-2.5-flash-lite-rank",
  materialMode: "search" as const,
  documentSource: "cleaned" as const,
  searchType: "mmr" as const,
  mmrVariety: 60,
  maxOutputTokens: 3000,
};

describe("useTurnStream", () => {
  it("streams tokens and hands the saved turn to the conversation when done arrives", async () => {
    let sent: Record<string, unknown> = {};
    server.use(
      http.post(`${API}/cases/c1/turns/stream`, async ({ request }) => {
        sent = (await request.json()) as Record<string, unknown>;
        return streamResponse([
          { type: "status", stage: "retrieving" },
          {
            type: "sources",
            sources: [{ citation_number: 1, category: "orders", filename: "o.pdf", score: 0.9, text: "x" }],
            warnings: [],
          },
          { type: "token", text: "IN THE " },
          { type: "token", text: "COURT" },
          { type: "done", turn: { id: "t1" }, output_limit_tokens: null },
        ]);
      }),
    );
    const { result } = renderHook(() => useTurnStream("c1"), {
      wrapper: createWrapper(createTestQueryClient()),
    });
    await act(() => result.current.ask(ASK_INPUT));
    expect(sent).toMatchObject({
      thinking_level: "Low",
      chunk_count: 8,
      rerank_model_id: "gemini-2.5-flash-lite-rank",
      material_mode: "search",
      document_source: "cleaned",
      search_type: "mmr",
      mmr_variety: 60,
      max_output_tokens: 3000,
      question: "Draft an order",
      model_id: "gemini-2.5-flash-lite",
      categories: ["orders"],
    });
    expect(typeof sent.turn_id).toBe("string");
    await waitFor(() => expect(result.current.pendingTurn).toBeNull());
  });

  it("keeps the partial answer and shows the message when an error event arrives", async () => {
    server.use(
      http.post(`${API}/cases/c1/turns/stream`, () =>
        streamResponse([
          { type: "token", text: "partial" },
          { type: "error", code: "stream_failed", message: "The answer stopped unexpectedly." },
        ]),
      ),
    );
    const { result } = renderHook(() => useTurnStream("c1"), { wrapper: createWrapper() });
    await act(() => result.current.ask(ASK_INPUT));
    expect(result.current.pendingTurn).toMatchObject({
      answer: "partial",
      error: "The answer stopped unexpectedly.",
      stage: "finished",
    });
    expect(result.current.isStreaming).toBe(false);
  });

  it("shows the envelope message without reading a stream when the API returns 429", async () => {
    server.use(
      http.post(`${API}/cases/c1/turns/stream`, () =>
        HttpResponse.json({ code: "rate_limited", message: "Too many assistant requests." }, { status: 429 }),
      ),
    );
    const { result } = renderHook(() => useTurnStream("c1"), { wrapper: createWrapper() });
    await act(() => result.current.ask(ASK_INPUT));
    expect(result.current.pendingTurn?.error).toBe("Too many assistant requests.");
  });
});
