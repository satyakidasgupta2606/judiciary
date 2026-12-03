import { useState } from "react";
import { RequireAdmin } from "@/features/models/components/RequireAdmin";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { ScrollingRow, ScrollingRows } from "@/shared/components/ScrollingRows";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useDeleteLawyer, useLawyers } from "../hooks";
import type { Lawyer } from "../types";
import { AdvocateForm } from "./AdvocateForm";

/** "AOR 1234 · Uttar Pradesh · 9876543210": what fits beside the name in a row. */
function describeAdvocate(advocate: Lawyer): string {
  return [advocate.aor_code ? `AOR ${advocate.aor_code}` : "", advocate.state, advocate.mobile]
    .filter(Boolean)
    .join(" · ");
}

/** Master -> Advocates (admins): names and contact details; the names fill every case's lawyer dropdowns. */
export function AdvocatesPage() {
  return (
    <RequireAdmin>
      <AdvocatesContent />
    </RequireAdmin>
  );
}

function AdvocatesContent() {
  const advocates = useLawyers();
  const deleteLawyer = useDeleteLawyer();
  const showSnackbar = useSnackbar();
  const [editing, setEditing] = useState<Lawyer | null>(null);
  const [toDelete, setToDelete] = useState<Lawyer | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Advocates"
        supportingText="Their names are offered in the Lawyers (Petitioners) and Lawyers (Respondents) dropdowns of every case."
      />
      <Card>
        {/* A new key resets the form when switching between adding and editing. */}
        <AdvocateForm key={editing?.id ?? "new"} editing={editing} onDone={() => setEditing(null)} />
      </Card>
      <ErrorNotice error={advocates.error ?? deleteLawyer.error} title="That didn't work" />
      {advocates.isPending ? (
        <LoadingState label="Loading advocates…" />
      ) : advocates.data?.length ? (
        <section aria-labelledby="advocate-list-heading" className="flex flex-col gap-2">
          <h3 id="advocate-list-heading" className="text-title-small">
            {advocates.data.length} {advocates.data.length === 1 ? "advocate" : "advocates"}
          </h3>
          <ScrollingRows label="Advocates">
            {advocates.data.map((advocate) => (
              <ScrollingRow key={advocate.id}>
                <span className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="truncate">{advocate.name}</span>
                  <span className="truncate text-body-small text-on-surface-variant">
                    {describeAdvocate(advocate)}
                  </span>
                </span>
                <IconButton
                  icon="edit"
                  label={`Edit ${advocate.name}`}
                  onClick={() => setEditing(advocate)}
                />
                <IconButton
                  icon="delete"
                  label={`Delete ${advocate.name}`}
                  onClick={() => setToDelete(advocate)}
                />
              </ScrollingRow>
            ))}
          </ScrollingRows>
        </section>
      ) : (
        <p className="text-body-medium text-on-surface-variant">No advocates yet. Add the first one above.</p>
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this advocate?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const advocate = toDelete;
          setToDelete(null);
          if (!advocate) return;
          if (editing?.id === advocate.id) setEditing(null);
          deleteLawyer.mutate(advocate.id, { onSuccess: () => showSnackbar(`${advocate.name} deleted`) });
        }}
      >
        “{toDelete?.name}” is removed from the dropdowns. Cases that already list them keep them.
      </ConfirmDialog>
    </div>
  );
}
