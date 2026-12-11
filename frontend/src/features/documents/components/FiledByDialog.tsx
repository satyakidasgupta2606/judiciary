import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useActiveCase } from "@/features/cases/hooks";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { documentsApi } from "../api";
import { useInvalidateDocuments } from "../hooks";
import type { Document } from "../types";
import { FiledByFields, type FiledBy } from "./FiledByFields";

const toFiledBy = (document: Document | null): FiledBy =>
  document?.filed_by.length &&
  (document.filed_by_side === "petitioner" || document.filed_by_side === "respondent")
    ? { side: document.filed_by_side, names: document.filed_by }
    : null;

/** Edit who filed a writ petition or affidavit: the same pickers as on upload. Saving changes
 *  only the document's record; it isn't embedded again. */
export function FiledByDialog({ document, onClose }: { document: Document | null; onClose: () => void }) {
  const legalCase = useActiveCase();
  const invalidateDocuments = useInvalidateDocuments(legalCase.id);
  const showSnackbar = useSnackbar();
  const [value, setValue] = useState<FiledBy>(null);
  const save = useMutation({
    mutationFn: (filedBy: FiledBy) =>
      documentsApi.updateFiledBy(legalCase.id, document?.category ?? "", document?.filename ?? "", filedBy),
    onSuccess: (saved) => {
      invalidateDocuments();
      showSnackbar(`Saved who filed ${saved.filename}`);
      onClose();
    },
  });

  useEffect(() => {
    setValue(toFiledBy(document)); // start from what is saved, each time it opens
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another document is opened
  }, [document]);

  return (
    <Dialog
      isOpen={document !== null}
      onClose={onClose}
      title="Filed by"
      subtitle={document?.filename}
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
      <div className="flex min-h-72 flex-col gap-3">
        <FiledByFields
          petitioners={legalCase.petitioner_names}
          respondents={legalCase.respondent_names}
          value={value}
          onChange={setValue}
        />
        <ErrorNotice error={save.error} title="Couldn't save who filed it" />
      </div>
    </Dialog>
  );
}
