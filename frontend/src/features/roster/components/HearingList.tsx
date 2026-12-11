import { useState } from "react";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { formatShortDate, formatTime } from "../dates";
import { useDeleteHearing } from "../hooks";
import type { Hearing } from "../types";
import { HearingForm } from "./HearingForm";
import { HearingItem } from "./HearingItem";
import { RescheduleDialog } from "./RescheduleDialog";

type HearingListProps = {
  hearings: Hearing[];
  /** Show each hearing's date (for a list across dates). */
  isShowingDate?: boolean;
};

/** Hearings with Edit, Reschedule and Delete (and their dialogs): a day's, or a case's. */
export function HearingList({ hearings, isShowingDate = false }: HearingListProps) {
  const deleteHearing = useDeleteHearing();
  const showSnackbar = useSnackbar();
  const [toEdit, setToEdit] = useState<Hearing | null>(null);
  const [toReschedule, setToReschedule] = useState<Hearing | null>(null);
  const [toDelete, setToDelete] = useState<Hearing | null>(null);

  return (
    <>
      <ErrorNotice error={deleteHearing.error} title="Couldn't delete the hearing" />
      <ul className="flex flex-col gap-2">
        {hearings.map((hearing) => (
          <HearingItem
            key={hearing.id}
            hearing={hearing}
            isShowingDate={isShowingDate}
            onEdit={setToEdit}
            onReschedule={setToReschedule}
            onDelete={setToDelete}
          />
        ))}
      </ul>
      <Dialog isOpen={toEdit !== null} onClose={() => setToEdit(null)} title="Edit hearing" variant="wide">
        {/* Keyed so each hearing starts with its own values. */}
        {toEdit ? (
          <HearingForm
            key={toEdit.id}
            date={toEdit.hearing_date}
            editing={toEdit}
            onDone={() => setToEdit(null)}
          />
        ) : null}
      </Dialog>
      <RescheduleDialog hearing={toReschedule} onClose={() => setToReschedule(null)} />
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete this hearing?"
        confirmLabel="Delete"
        isDestructive
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const hearing = toDelete;
          setToDelete(null);
          if (!hearing) return;
          deleteHearing.mutate(hearing.id, { onSuccess: () => showSnackbar(`${hearing.case_no} deleted`) });
        }}
      >
        {toDelete
          ? `${toDelete.case_no} in Court No ${toDelete.court_no} on ${formatShortDate(toDelete.hearing_date)} at ${formatTime(toDelete.start_time)} is removed from the roster. This cannot be undone.`
          : null}
        {toDelete?.rescheduled_from_date
          ? ` It was rescheduled from ${formatShortDate(toDelete.rescheduled_from_date)}; that date stays rescheduled and is not shown again.`
          : null}
      </ConfirmDialog>
    </>
  );
}
