import type { PromptPart } from "@/shared/lib/prompt";
import type { SummaryPromptCall } from "./types";

/** Each model call's messages as prompt parts: "Part 2 of 5 of the document · instructions". */
export function toPromptParts(calls: SummaryPromptCall[]): PromptPart[] {
  return calls.flatMap((call) =>
    call.messages.map((message) => ({
      title: `${call.label} · ${message.role === "system" ? "instructions" : "text sent"}`,
      content: message.content,
      isTruncated: call.is_truncated && message.role !== "system",
    })),
  );
}
