import { useState, type SyntheticEvent } from "react";
import { RequireAdmin } from "@/features/models/components/RequireAdmin";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { ScrollingRow, ScrollingRows } from "@/shared/components/ScrollingRows";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useAddState, useDeleteState, useStates } from "../hooks";
import type { State } from "../types";

/** Master -> States (admins): the State dropdown of Master -> Advocates. */
export function StatesPage() {
  return (
    <RequireAdmin>
      <StatesContent />
    </RequireAdmin>
  );
}

function StatesContent() {
  const states = useStates();
  const addState = useAddState();
  const deleteState = useDeleteState();
  const showSnackbar = useSnackbar();
  const [name, setName] = useState("");
  const [toDelete, setToDelete] = useState<State | null>(null);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    addState.mutate(trimmed, {
      onSuccess: (added) => {
        setName("");
        showSnackbar(`${added.name} added`);
      },
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="States"
        supportingText="Offered in an advocate's State. Starts with India's 28 states and 8 union territories."
      />
      <Card>
        <form className="flex items-start gap-3" onSubmit={handleSubmit}>
          <TextField
            label="State or union territory"
            className="flex-1"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            type="submit"
            icon="add"
            className="mt-2"
            isLoading={addState.isPending}
            disabledReason={name.trim() ? null : "Type a name first"}
          >
            Add
          </Button>
        </form>
        <ErrorNotice error={addState.error} title="Couldn't add the state" />
      </Card>
      <ErrorNotice error={states.error ?? deleteState.error} title="That didn't work" />
      {states.isPending ? (
        <LoadingState label="Loading states…" />
      ) : states.data?.length ? (
        <section aria-labelledby="state-list-heading" className="flex flex-col gap-2">
          <h3 id="state-list-heading" className="text-title-small">
            {states.data.length} {states.data.length === 1 ? "state" : "states"}
          </h3>
          <ScrollingRows label="States">
            {states.data.map((state) => (
              <ScrollingRow key={state.id}>
                <span className="flex-1 truncate">{state.name}</span>
                <IconButton icon="delete" label={`Delete ${state.name}`} onClick={() => setToDelete(state)} />
              </ScrollingRow>
            ))}
          </ScrollingRows>
        </section>
      ) : null}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this state?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const state = toDelete;
          setToDelete(null);
          if (state) deleteState.mutate(state.id, { onSuccess: () => showSnackbar(`${state.name} deleted`) });
        }}
      >
        “{toDelete?.name}” is removed from the State dropdown. Advocates whose address names it keep it.
      </ConfirmDialog>
    </div>
  );
}
