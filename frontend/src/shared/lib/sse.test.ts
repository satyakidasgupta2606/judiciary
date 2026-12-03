import { describe, expect, it } from "vitest";
import { readSseJson } from "./sse";

function createStream(parts: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
}

describe("readSseJson", () => {
  it("joins frames split across reads and skips heartbeats when they arrive", async () => {
    const parts = [
      'data: {"type":"tok',
      'en","text":"a\\nb"}\n',
      "\n: ping\n\n",
      'data: {"type":"done"}\n\n',
    ];
    const events: unknown[] = [];
    for await (const event of readSseJson(createStream(parts))) events.push(event);
    expect(events).toEqual([{ type: "token", text: "a\nb" }, { type: "done" }]);
  });
});
