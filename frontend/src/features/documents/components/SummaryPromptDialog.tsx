import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { PromptView } from "@/shared/components/PromptView";
import { promptToText } from "@/shared/lib/prompt";
import { documentsApi } from "../api";
import { toPromptParts } from "../summaryPrompt";
import type { Document } from "../types";

type SummaryPromptDialogProps = { caseId: string; document: Document | null; onClose: () => void };

/** A saved summary's Prompt icon: what the model was sent, each call in order. */
export function SummaryPromptDialog({ caseId, document, onClose }: SummaryPromptDialogProps) {
  const prompt = useQuery({
    queryKey: ["documents", caseId, document?.category, document?.filename, "prompt"],
    queryFn: ({ signal }) =>
      documentsApi.getSummaryPrompt(caseId, document?.category ?? "", document?.filename ?? "", signal),
    enabled: document !== null,
    staleTime: Infinity, // replaced only by saving the summary again, which reloads the list
  });
  const [isCopied, setIsCopied] = useState(false);
  const calls = prompt.data?.calls ?? [];
  const parts = toPromptParts(calls);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(promptToText(parts));
      setIsCopied(true);
    } catch {
      setIsCopied(false); // the browser refused: the text can still be selected
    }
  }

  function close() {
    setIsCopied(false);
    onClose();
  }

  return (
    <Dialog
      isOpen={document !== null}
      onClose={close}
      title="Prompt"
      subtitle={document?.filename}
      variant="wide"
      actions={
        <>
          {calls.length ? (
            <Button
              variant="text"
              icon={isCopied ? "check" : "contentCopy"}
              onClick={() => void copyPrompt()}
            >
              {isCopied ? "Copied" : "Copy prompt"}
            </Button>
          ) : null}
          <Button variant="text" onClick={close}>
            Close
          </Button>
        </>
      }
    >
      {prompt.isPending && document ? <LoadingState label="Loading the prompt…" /> : null}
      <ErrorNotice error={prompt.error} title="Couldn't load the prompt" />
      {calls.length ? (
        <PromptView
          parts={parts}
          callCount={calls.length}
          isOpen={(index) => index === 1}
          truncatedNote="Very long document text is cut here, for viewing only: the model was sent all of it."
        />
      ) : null}
    </Dialog>
  );
}
