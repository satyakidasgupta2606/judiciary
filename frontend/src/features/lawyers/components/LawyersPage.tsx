import { useState, type SyntheticEvent } from "react";
import { RequireAdmin } from "@/features/models/components/RequireAdmin";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useAddLawyer, useDeleteLawyer, useLawyers } from "../hooks";
import type { Lawyer } from "../types";
import { LawyerRow, LawyerRows } from "./LawyerRows";

/** Master -> Lawyers (admins): the names offered in every case's lawyer dropdowns. */
export function LawyersPage() {
  return (
    <RequireAdmin>
      <LawyersContent />
    </RequireAdmin>
  );
}

function LawyersContent() {
  const lawyers = useLawyers();
  const addLawyer = useAddLawyer();
  const deleteLawyer = useDeleteLawyer();
  const showSnackbar = useSnackbar();
  const [name, setName] = useState("");
  const [toDelete, setToDelete] = useState<Lawyer | null>(null);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    addLawyer.mutate(
      { name: trimmed },
      {
        onSuccess: (added) => {
          setName("");
          showSnackbar(`${added.name} added`);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Lawyers"
        supportingText="Names offered in the Lawyers (Petitioners) and Lawyers (Respondents) dropdowns of every case."
      />
      <Card>
        <form className="flex items-start gap-3" onSubmit={handleSubmit}>
          <TextField
            label="Lawyer's name"
            className="flex-1"
            value={name}
            maxLength={200}
            onChange={(event) => setName(event.target.value)}
            supportingText="As it should appear on cases, e.g. Kapil Sibal, Sr. Adv."
          />
          <Button
            type="submit"
            icon="personAdd"
            className="mt-2"
            isLoading={addLawyer.isPending}
            disabledReason={name.trim() ? null : "Type a name first"}
          >
            Add
          </Button>
        </form>
        <ErrorNotice error={addLawyer.error} title="Couldn't add the lawyer" />
      </Card>
      <ErrorNotice error={lawyers.error ?? deleteLawyer.error} title="That didn't work" />
      {lawyers.isPending ? (
        <LoadingState label="Loading lawyers…" />
      ) : lawyers.data?.length ? (
        <section aria-labelledby="lawyer-list-heading" className="flex flex-col gap-2">
          <h3 id="lawyer-list-heading" className="text-title-small">
            {lawyers.data.length} {lawyers.data.length === 1 ? "lawyer" : "lawyers"}
          </h3>
          <LawyerRows label="Lawyers">
            {lawyers.data.map((lawyer) => (
              <LawyerRow key={lawyer.id}>
                <span className="flex-1 truncate">{lawyer.name}</span>
                <IconButton
                  icon="delete"
                  label={`Delete ${lawyer.name}`}
                  disabledReason={
                    deleteLawyer.isPending && deleteLawyer.variables === lawyer.id ? "Deleting…" : null
                  }
                  onClick={() => setToDelete(lawyer)}
                />
              </LawyerRow>
            ))}
          </LawyerRows>
        </section>
      ) : (
        <p className="text-body-medium text-on-surface-variant">No lawyers yet. Add the first one above.</p>
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this lawyer?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const lawyer = toDelete;
          setToDelete(null);
          if (lawyer) {
            deleteLawyer.mutate(lawyer.id, { onSuccess: () => showSnackbar(`${lawyer.name} deleted`) });
          }
        }}
      >
        “{toDelete?.name}” is removed from the dropdowns. Cases that already list them keep them.
      </ConfirmDialog>
    </div>
  );
}
