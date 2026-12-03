import { useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { getErrorMessage } from "@/shared/lib/apiError";
import { useCreateFolder } from "../hooks";
import type { Folder } from "../types";

type NewFolderFormProps = { caseId: string; onCreated: (folder: Folder) => void };

/** Creates a folder in this case; it appears after Judgement. */
export function NewFolderForm({ caseId, onCreated }: NewFolderFormProps) {
  const createFolder = useCreateFolder(caseId);
  const showSnackbar = useSnackbar();
  const [name, setName] = useState("");

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    createFolder.mutate(name, {
      onSuccess: (folder) => {
        setName("");
        onCreated(folder);
        showSnackbar(`Folder ${folder.label} created`);
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-start gap-3">
      <TextField
        label="New Folder"
        name="folder_name"
        value={name}
        maxLength={60}
        className="min-w-0 flex-1 basis-60"
        supportingText="Saved in lowercase with hyphens, e.g. Land Records → land-records."
        error={createFolder.error ? getErrorMessage(createFolder.error) : null}
        onChange={(event) => {
          setName(event.target.value);
          if (createFolder.error) createFolder.reset();
        }}
      />
      <Button
        type="submit"
        variant="tonal"
        icon="createNewFolder"
        className="mt-7"
        disabledReason={name.trim() ? null : "Type a folder name first."}
        isLoading={createFolder.isPending}
      >
        Create
      </Button>
    </form>
  );
}
