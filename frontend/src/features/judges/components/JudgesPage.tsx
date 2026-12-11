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
import { formatDate } from "@/shared/lib/format";
import { useDeleteJudge, useJudges } from "../hooks";
import type { Judge } from "../types";
import { JudgeForm } from "./JudgeForm";

/** "Supreme Court · Chief Justice · retires 9 Feb 2027": what fits beside the name in a row. */
function describeJudge(judge: Judge): string {
  return [
    judge.court,
    judge.is_chief_justice ? "Chief Justice" : "",
    judge.date_of_retirement ? `retires ${formatDate(judge.date_of_retirement)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Master -> Judges (admins). */
export function JudgesPage() {
  return (
    <RequireAdmin>
      <JudgesContent />
    </RequireAdmin>
  );
}

function JudgesContent() {
  const judges = useJudges();
  const deleteJudge = useDeleteJudge();
  const showSnackbar = useSnackbar();
  const [editing, setEditing] = useState<Judge | null>(null);
  const [toDelete, setToDelete] = useState<Judge | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Judges"
        supportingText="Judges of the Supreme Court, High Courts and District Courts."
      />
      <Card>
        {/* A new key resets the form when switching between adding and editing. */}
        <JudgeForm key={editing?.id ?? "new"} editing={editing} onDone={() => setEditing(null)} />
      </Card>
      <ErrorNotice error={judges.error ?? deleteJudge.error} title="That didn't work" />
      {judges.isPending ? (
        <LoadingState label="Loading judges…" />
      ) : judges.data?.length ? (
        <section aria-labelledby="judge-list-heading" className="flex flex-col gap-2">
          <h3 id="judge-list-heading" className="text-title-small">
            {judges.data.length} {judges.data.length === 1 ? "judge" : "judges"}
          </h3>
          <ScrollingRows label="Judges">
            {judges.data.map((judge) => (
              <ScrollingRow key={judge.id}>
                <span className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="truncate">{judge.name}</span>
                  <span className="truncate text-body-small text-on-surface-variant">
                    {describeJudge(judge)}
                  </span>
                </span>
                <IconButton icon="edit" label={`Edit ${judge.name}`} onClick={() => setEditing(judge)} />
                <IconButton icon="delete" label={`Delete ${judge.name}`} onClick={() => setToDelete(judge)} />
              </ScrollingRow>
            ))}
          </ScrollingRows>
        </section>
      ) : (
        <p className="text-body-medium text-on-surface-variant">No judges yet. Add the first one above.</p>
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this judge?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const judge = toDelete;
          setToDelete(null);
          if (!judge) return;
          if (editing?.id === judge.id) setEditing(null);
          deleteJudge.mutate(judge.id, { onSuccess: () => showSnackbar(`${judge.name} deleted`) });
        }}
      >
        “{toDelete?.name}” of the {toDelete?.court} is deleted from Master → Judges. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
