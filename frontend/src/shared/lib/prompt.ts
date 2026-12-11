/** One part of a prompt as sent to a model, for the Prompt views (Ask AI, Summary). */
export type PromptPart = { title: string; content: string; isTruncated?: boolean };

/** The whole prompt as text, each part under its heading: for Copy all. */
export const promptToText = (parts: PromptPart[]) =>
  parts.map((part) => `### ${part.title}\n\n${part.content}`).join("\n\n");
