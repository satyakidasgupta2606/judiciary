import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useActiveCase } from "@/features/cases/hooks";
import { useJudges } from "@/features/judges/hooks";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { documentsApi } from "../api";
import { useInvalidateDocuments } from "../hooks";
import type { Document } from "../types";
import type { ProceedingPeople } from "../proceedingPeople";
import { ProceedingPeopleFields } from "./ProceedingPeopleFields";

/** Edit a court proceeding's judges and each side's advocates. Saving changes only the
 *  document's record; it isn't embedded again. */
export function ProceedingPeopleDialog({ document, onClose }: { document: Document; onClose: () => void }) {
  const legalCase = useActiveCase();
  const judges = useJudges();
  const invalidateDocuments = useInvalidateDocuments(legalCase.id);
  const showSnackbar = useSnackbar();
  const masterNames = new Set((judges.data ?? []).map((judge) => judge.name));
  // Older proceedings had judges read from their text, which may not be in Master -> Judges:
  // they can't be chosen, so say so.
  const fromText = judges.data ? document.judges.filter((name) => !masterNames.has(name)) : [];
  const [value, setValue] = useState<ProceedingPeople>({
    hearingDate: document.hearing_date_iso ?? "",
    judges: document.judges,
    petitionerAdvocates: document.petitioner_advocates,
    respondentAdvocates: document.respondent_advocates,
  });
  const save = useMutation({
    mutationFn: (people: ProceedingPeople) =>
      documentsApi.updatePeople(legalCase.id, document.filename, {
        ...people,
        judges: people.judges.filter((name) => masterNames.has(name)),
      }),
    onSuccess: (saved) => {
      invalidateDocuments();
      showSnackbar(`Saved the hearing details of ${saved.filename}`);
      onClose();
    },
  });

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Hearing date, judges and advocates"
      subtitle={document.header || document.filename}
      variant="wide"
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="text" isLoading={save.isPending} onClick={() => save.mutate(value)}>
            Save
          </Button>
        </>
      }
    >
      {/* Room below the pickers for their open list of names. */}
      <div className="flex min-h-80 flex-col gap-3">
        {fromText.length ? (
          <p className="text-body-medium text-on-surface-variant">
            Saved earlier from the document&apos;s text: {fromText.join(", ")}. Not in Master → Judges, so not
            listed here; saving keeps only the judges chosen below.
          </p>
        ) : null}
        <ProceedingPeopleFields value={value} onChange={setValue} />
        <ErrorNotice error={save.error} title="Couldn't save the hearing details" />
      </div>
    </Dialog>
  );
}
