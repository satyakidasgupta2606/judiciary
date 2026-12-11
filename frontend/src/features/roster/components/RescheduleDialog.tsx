import { useId, useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { DateField } from "@/shared/components/DateField";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { formatShortDate, formatTime, isIsoDate } from "../dates";
import { useRescheduleHearing } from "../hooks";
import type { Hearing } from "../types";

type RescheduleDialogProps = { hearing: Hearing | null; onClose: () => void };

/** A new date and time; the hearing stays on its old date too, marked rescheduled. */
export function RescheduleDialog({ hearing, onClose }: RescheduleDialogProps) {
  return (
    <Dialog isOpen={hearing !== null} onClose={onClose} title="Reschedule" actions={null}>
      {/* Keyed so each hearing starts with fresh fields. */}
      {hearing ? <RescheduleForm key={hearing.id} hearing={hearing} onClose={onClose} /> : null}
    </Dialog>
  );
}

function RescheduleForm({ hearing, onClose }: { hearing: Hearing; onClose: () => void }) {
  const formId = useId();
  const reschedule = useRescheduleHearing();
  const showSnackbar = useSnackbar();
  // Starts at the hearing's own date and time: change either one.
  const [date, setDate] = useState(hearing.hearing_date);
  const [time, setTime] = useState(hearing.start_time);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isIsoDate(date) || !time)
      return setError(date ? "Enter the date as dd/mm/yyyy." : "Pick the new date and time.");
    if (date === hearing.hearing_date && time === hearing.start_time) {
      return setError("Pick a different date or time.");
    }
    setError(null);
    reschedule.mutate(
      { id: hearing.id, body: { hearing_date: date, start_time: time, reason: reason.trim() } },
      {
        onSuccess: (moved) => {
          showSnackbar(
            `${moved.case_no} rescheduled to ${formatShortDate(moved.hearing_date)}, ${formatTime(moved.start_time)}`,
          );
          onClose();
        },
      },
    );
  }

  return (
    <form id={formId} className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
      <p>
        {hearing.case_no}, Court No {hearing.court_no}: now {formatShortDate(hearing.hearing_date)},{" "}
        {formatTime(hearing.start_time)}. It moves to the new date and time; the old date is kept in the
        record but no longer shown.
      </p>
      <DateField label="New date" value={date} onChange={setDate} error={error} required />
      <TextField
        label="New time"
        type="time"
        value={time}
        onChange={(event) => setTime(event.target.value)}
        required
      />
      <TextArea
        label="Reason (optional)"
        rows={2}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        supportingText="e.g. Bench not sitting"
      />
      <ErrorNotice error={reschedule.error} title="Couldn't reschedule" />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="text" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="text" icon="eventRepeat" isLoading={reschedule.isPending}>
          Reschedule
        </Button>
      </div>
    </form>
  );
}
