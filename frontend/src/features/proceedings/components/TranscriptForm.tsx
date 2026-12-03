import { useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useCreateTranscript } from "../hooks";

type TranscriptFormProps = { caseId: string; initialText: string; onSaved: () => void };

/** Review and correct a transcript before it is saved as a court proceeding. */
export function TranscriptForm({ caseId, initialText, onSaved }: TranscriptFormProps) {
  const createTranscript = useCreateTranscript(caseId);
  const showSnackbar = useSnackbar();
  const [text, setText] = useState(initialText);
  const [label, setLabel] = useState("hearing");

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    createTranscript.mutate(
      { label: label.trim() || "hearing", text },
      {
        onSuccess: (result) => {
          showSnackbar(`Saved as proceeding ${result.document.filename}`);
          onSaved();
        },
      },
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <TextArea
        label="Transcript"
        rows={10}
        value={text}
        onChange={(event) => setText(event.target.value)}
        supportingText="Review and correct the text before saving."
      />
      <TextField
        label="Label (used as the file name)"
        value={label}
        maxLength={100}
        onChange={(event) => setLabel(event.target.value)}
      />
      <ErrorNotice error={createTranscript.error} title="Could not save the transcript" />
      <Button
        type="submit"
        icon="save"
        className="self-start"
        isLoading={createTranscript.isPending}
        disabledReason={text.trim() ? null : "Type or paste the transcript first."}
      >
        Save as court proceeding
      </Button>
    </form>
  );
}
