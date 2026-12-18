import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { describeTimeLeft, useCountdown } from "../countdown";
import type { Floor, FloorCreate } from "../types";

const PRESETS = ["none", "2", "5", "10", "15", "20", "30", "45", "60", "other"] as const;
type Preset = (typeof PRESETS)[number];
const MORE_TIME = [2, 5, 10];
const MAX_MINUTES = 180; // config.FLOOR_TIME_LIMIT_MAX_MINUTES

/**
 * The Lead Judge clicked an advocate's name. Not called on yet: choose a time limit (or none)
 * and call on them. Already called on: see their time, give more, or end the call.
 */
export function CallOnDialog({
  name,
  floor,
  isSaving,
  onSave,
  onClose,
}: {
  name: string;
  floor: Floor | null;
  isSaving: boolean;
  onSave: (body: FloorCreate) => void;
  onClose: () => void;
}) {
  const isCalled = floor?.name === name;
  const secondsLeft = useCountdown(isCalled ? floor.ends_at : null);
  const [preset, setPreset] = useState<Preset>("10");
  const [other, setOther] = useState("");
  const otherMinutes = Number(other);
  const isOtherValid = Number.isInteger(otherMinutes) && otherMinutes >= 1 && otherMinutes <= MAX_MINUTES;
  const isOther = preset === "other";
  const minutes = isOther ? (isOtherValid ? otherMinutes : null) : preset === "none" ? null : Number(preset);
  const someoneElse = floor && !isCalled ? floor.name : null;

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={isCalled ? `${name} has the floor` : `Call on ${name}`}
      actions={
        isCalled ? (
          <>
            <Button variant="text" onClick={onClose}>
              Close
            </Button>
            <Button variant="tonal" isLoading={isSaving} onClick={() => onSave({ name: null })}>
              End the call
            </Button>
          </>
        ) : (
          <>
            <Button variant="text" onClick={onClose}>
              Cancel
            </Button>
            <Button
              isLoading={isSaving}
              disabledReason={isOther && !isOtherValid ? `Enter 1 to ${String(MAX_MINUTES)} minutes` : null}
              onClick={() => onSave({ name, time_limit_minutes: minutes })}
            >
              Call on
            </Button>
          </>
        )
      }
    >
      {isCalled ? (
        <div className="flex flex-col gap-4">
          <p className="text-body-large" aria-live="polite">
            {secondsLeft === null
              ? "No time limit."
              : `${describeTimeLeft(secondsLeft)} (${String(floor.time_limit_minutes)} min given).`}{" "}
            Their screen shows the time.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-label-large text-on-surface-variant">
              {secondsLeft === null ? "Give a limit:" : "More time:"}
            </span>
            {MORE_TIME.map((more) => (
              <Button
                key={more}
                variant="outlined"
                isLoading={isSaving}
                onClick={() => onSave({ name, add_minutes: more })}
              >
                {`+${String(more)} min`}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {someoneElse ? (
            <p className="text-body-medium text-on-surface-variant">
              {someoneElse} has the floor now; calling on {name} ends that.
            </p>
          ) : null}
          <div className="flex flex-wrap items-start gap-3">
            <div className="w-56">
              <SelectField
                label="Time limit"
                value={preset}
                onChange={(event) => setPreset(event.target.value as Preset)}
              >
                {PRESETS.map((value) => (
                  <option key={value} value={value}>
                    {value === "none" ? "No limit" : value === "other" ? "Other…" : `${value} minutes`}
                  </option>
                ))}
              </SelectField>
            </div>
            {isOther ? (
              <div className="w-40">
                <TextField
                  label="Minutes"
                  inputMode="numeric"
                  autoFocus
                  value={other}
                  onChange={(event) => setOther(event.target.value.replace(/\D/g, ""))}
                  error={other && !isOtherValid ? `1 to ${String(MAX_MINUTES)}` : undefined}
                />
              </div>
            ) : null}
          </div>
          <p className="text-body-small text-on-surface-variant">
            Their name lights up on their screen with the time counting down; you see it here too. Nothing is
            cut off when the time is up.
          </p>
        </div>
      )}
    </Dialog>
  );
}
