import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { PromptView } from "@/shared/components/PromptView";
import { promptToText } from "@/shared/lib/prompt";
import { turnsApi } from "../api";
import type { TurnPrompt } from "../types";

type PromptMessage = TurnPrompt["messages"][number];

/** A heading for each part of the prompt, in the order it was sent. */
function describeParts(messages: PromptMessage[], lastPartTitle: string): string[] {
  const historyCount = messages.filter((message) => message.role === "ai").length;
  let question = 0;
  let answer = 0;
  return messages.map((message, index) => {
    if (message.role === "system") return "Instructions to the model";
    if (message.role === "ai") return `Earlier answer ${++answer} of ${historyCount}`;
    if (index === messages.length - 1) return lastPartTitle;
    return `Earlier question ${++question} of ${historyCount}`;
  });
}

/** Where a prompt comes from: an Ask AI answer, or an AI argument in a hearing. */
export type PromptSource = {
  queryKey: readonly unknown[];
  load: (signal: AbortSignal) => Promise<TurnPrompt>;
  /** The heading of the last part (the one with the case details and passages). */
  lastPartTitle: string;
};

/** Ask AI -> Prompt: the prompt sent to the model for one answer, part by part, with Copy. */
export function PromptDialog({
  caseId,
  turnId,
  onClose,
}: {
  caseId: string;
  turnId: string | null;
  onClose: () => void;
}) {
  return (
    <PromptSourceDialog
      source={
        turnId === null
          ? null
          : {
              queryKey: ["turns", caseId, turnId, "prompt"],
              load: (signal) => turnsApi.getPrompt(caseId, turnId, signal),
              lastPartTitle: "This question, with case details and retrieved passages",
            }
      }
      onClose={onClose}
    />
  );
}

/** The prompt sent to the model, part by part, with Copy; open while `source` is set. */
export function PromptSourceDialog({
  source,
  onClose,
}: {
  source: PromptSource | null;
  onClose: () => void;
}) {
  const prompt = useQuery({
    queryKey: source?.queryKey ?? ["prompt", "none"],
    queryFn: ({ signal }) => (source ? source.load(signal) : Promise.reject(new Error("No prompt"))),
    enabled: source !== null,
    staleTime: Infinity, // a sent prompt never changes
  });
  const [isCopied, setIsCopied] = useState(false);
  const [copyError, setCopyError] = useState<unknown>(null);
  const messages = prompt.data?.messages ?? [];
  const titles = describeParts(messages, source?.lastPartTitle ?? "");
  const isTruncated = Boolean(prompt.data?.is_truncated);
  const parts = messages.map((message, index) => ({
    title: titles[index] ?? "",
    content: message.content,
    isTruncated: isTruncated && index === messages.length - 1,
  }));

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(promptToText(parts));
      setIsCopied(true);
      setCopyError(null);
    } catch (error) {
      setCopyError(error); // e.g. the browser refused clipboard access
    }
  }

  return (
    <Dialog
      isOpen={source !== null}
      onClose={() => {
        setIsCopied(false);
        onClose();
      }}
      title="Prompt sent to the model"
      variant="wide"
      actions={
        <>
          {messages.length ? (
            <Button variant="text" icon={isCopied ? "check" : "contentCopy"} onClick={() => void copyAll()}>
              {isCopied ? "Copied" : "Copy all"}
            </Button>
          ) : null}
          <Button variant="text" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {prompt.isPending ? <LoadingState label="Loading the prompt…" /> : null}
      <ErrorNotice error={prompt.error} title="Couldn't load the prompt" />
      <ErrorNotice error={copyError} title="Couldn't copy: select the text and copy it instead" />
      {messages.length ? (
        <PromptView
          parts={parts}
          truncatedNote="The prompt was too long to keep in full; the end of its longest part is missing here."
        />
      ) : null}
    </Dialog>
  );
}
