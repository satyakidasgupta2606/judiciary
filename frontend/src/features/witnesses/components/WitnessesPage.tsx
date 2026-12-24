import { useState } from "react";
import { useActiveCase } from "@/features/cases/hooks";
import { formatShortDate, formatTime } from "@/features/roster/dates";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { ScrollingRow, ScrollingRows } from "@/shared/components/ScrollingRows";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useDeleteWitness, useWitnesses } from "../hooks";
import type { Witness } from "../types";
import { WitnessForm } from "./WitnessForm";

/** "Male · 42 · Delhi · next 15/01/2027, 10:30 AM": what fits beside the name in a row. */
function describeWitness(witness: Witness): string {
  const next = witness.hearings[0];
  return [
    witness.gender,
    witness.age == null ? "" : `${String(witness.age)} yrs`,
    witness.state,
    next
      ? `${witness.hearings.length === 1 ? "hearing" : `${String(witness.hearings.length)} hearings, first`} ${formatShortDate(next.date)}, ${formatTime(next.time)}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Court Room -> Witness: the current case's witnesses and when each is to appear. */
export function WitnessesPage() {
  const legalCase = useActiveCase();
  const witnesses = useWitnesses(legalCase.id);
  const deleteWitness = useDeleteWitness(legalCase.id);
  const showSnackbar = useSnackbar();
  const [editing, setEditing] = useState<Witness | null>(null);
  const [toDelete, setToDelete] = useState<Witness | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Witness"
        supportingText={`Witnesses in ${legalCase.case_number}, and when each is to appear.`}
      />
      <Card>
        {/* A new key resets the form when switching between adding and editing. */}
        <WitnessForm
          key={editing?.id ?? "new"}
          caseId={legalCase.id}
          editing={editing}
          onDone={() => setEditing(null)}
        />
      </Card>
      <ErrorNotice error={witnesses.error ?? deleteWitness.error} title="That didn't work" />
      {witnesses.isPending ? (
        <LoadingState label="Loading witnesses…" />
      ) : witnesses.data?.length ? (
        <section aria-labelledby="witness-list-heading" className="flex flex-col gap-2">
          <h3 id="witness-list-heading" className="text-title-small">
            {witnesses.data.length} {witnesses.data.length === 1 ? "witness" : "witnesses"}
          </h3>
          <ScrollingRows label="Witnesses">
            {witnesses.data.map((witness) => (
              <ScrollingRow key={witness.id}>
                <span className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="truncate">{witness.name}</span>
                  <span className="truncate text-body-small text-on-surface-variant">
                    {describeWitness(witness)}
                  </span>
                </span>
                <IconButton icon="edit" label={`Edit ${witness.name}`} onClick={() => setEditing(witness)} />
                <IconButton
                  icon="delete"
                  label={`Delete ${witness.name}`}
                  onClick={() => setToDelete(witness)}
                />
              </ScrollingRow>
            ))}
          </ScrollingRows>
        </section>
      ) : (
        <p className="text-body-medium text-on-surface-variant">No witnesses yet. Add the first one above.</p>
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this witness?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const witness = toDelete;
          setToDelete(null);
          if (!witness) return;
          if (editing?.id === witness.id) setEditing(null);
          deleteWitness.mutate(witness.id, { onSuccess: () => showSnackbar(`${witness.name} deleted`) });
        }}
      >
        “{toDelete?.name}” and their hearing dates are removed from this case.
      </ConfirmDialog>
    </div>
  );
}
