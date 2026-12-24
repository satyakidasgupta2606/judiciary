import { useState, type SyntheticEvent } from "react";
import { useStates } from "@/features/states/hooks";
import { getToday } from "@/features/roster/dates";
import { Button } from "@/shared/components/Button";
import { DateField } from "@/shared/components/DateField";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { isIsoDate } from "@/shared/lib/dateInput";
import { ageFrom } from "../age";
import { useAddWitness, useUpdateWitness } from "../hooks";
import type { Witness, WitnessCreate } from "../types";

const GENDERS = ["Male", "Female", "Other"] as const;
const AGE_MAX = 130;
const PIN_PATTERN = /^[1-9]\d{5}$/;

type HearingRow = { key: number; date: string; time: string };

type Fields = {
  name: string;
  gender: string;
  dateOfBirth: string;
  age: string;
  address: string;
  state: string;
  pin: string;
};

type Errors = Partial<Record<keyof Fields | "hearings", string>>;

const EMPTY: Fields = { name: "", gender: "", dateOfBirth: "", age: "", address: "", state: "", pin: "" };

let nextKey = 1;
const newRow = (date = "", time = ""): HearingRow => ({ key: nextKey++, date, time });

function toFields(witness: Witness | null): Fields {
  if (!witness) return EMPTY;
  return {
    name: witness.name,
    gender: witness.gender,
    dateOfBirth: witness.date_of_birth ?? "",
    age: witness.age == null ? "" : String(witness.age),
    address: witness.address,
    state: witness.state,
    pin: witness.pin,
  };
}

/** Add or edit a witness: Name (required), Gender, Date of Birth, Age, Address, State, Pin,
 *  and the hearing dates and times they are to appear at (as many rows as needed). */
export function WitnessForm({
  caseId,
  editing,
  onDone,
}: {
  caseId: string;
  /** The witness being edited, or null to add a new one. */
  editing: Witness | null;
  onDone: () => void;
}) {
  const states = useStates();
  const addWitness = useAddWitness(caseId);
  const updateWitness = useUpdateWitness(caseId);
  const mutation = editing ? updateWitness : addWitness;
  const showSnackbar = useSnackbar();
  const [fields, setFields] = useState<Fields>(() => toFields(editing));
  const [rows, setRows] = useState<HearingRow[]>(() =>
    editing?.hearings.length
      ? editing.hearings.map((hearing) => newRow(hearing.date, hearing.time))
      : [newRow()],
  );
  const [errors, setErrors] = useState<Errors>({});
  const set = (key: keyof Fields) => (value: string) =>
    setFields((current) => ({ ...current, [key]: value }));
  const computedAge = ageFrom(fields.dateOfBirth);

  // A state since removed from Master -> States stays selectable for the witness who has it.
  const stateNames = (states.data ?? []).map((state) => state.name);
  if (fields.state && !stateNames.includes(fields.state)) stateNames.push(fields.state);

  const setRow = (key: number, change: Partial<HearingRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Errors = {};
    const name = fields.name.trim();
    if (!name) found.name = "Enter the witness's name.";
    if (fields.dateOfBirth && !isIsoDate(fields.dateOfBirth))
      found.dateOfBirth = "Enter the date as dd/mm/yyyy.";
    else if (fields.dateOfBirth && fields.dateOfBirth > getToday())
      found.dateOfBirth = "Can't be in the future.";
    const typedAge = fields.age.trim() === "" ? null : Number(fields.age);
    if (
      computedAge === null &&
      typedAge !== null &&
      !(Number.isInteger(typedAge) && typedAge >= 0 && typedAge <= AGE_MAX)
    )
      found.age = `Enter whole years, 0 to ${String(AGE_MAX)}.`;
    if (fields.pin && !PIN_PATTERN.test(fields.pin.trim()))
      found.pin = "Pin must be 6 digits, not starting with 0.";
    const filled = rows.filter((row) => row.date || row.time);
    if (filled.some((row) => !isIsoDate(row.date) || !/^\d{2}:\d{2}$/.test(row.time)))
      found.hearings = "Give each hearing both a date and a time, or remove the row.";
    setErrors(found);
    if (Object.keys(found).length) return;

    const body: WitnessCreate = {
      name,
      gender: fields.gender,
      date_of_birth: fields.dateOfBirth || null,
      age: computedAge ?? typedAge,
      address: fields.address.trim(),
      state: fields.state,
      pin: fields.pin.trim(),
      hearings: filled.map((row) => ({ date: row.date, time: row.time })),
    };
    const finish = (saved: Witness) => {
      showSnackbar(`${saved.name} ${editing ? "saved" : "added"}`);
      setFields(EMPTY);
      setRows([newRow()]);
      onDone();
    };
    if (editing) updateWitness.mutate({ id: editing.id, body }, { onSuccess: finish });
    else addWitness.mutate(body, { onSuccess: finish });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
      <h3 className="text-title-small">{editing ? `Edit ${editing.name}` : "Add a witness"}</h3>
      <div className="grid gap-3 medium:grid-cols-2">
        <TextField
          label="Name"
          value={fields.name}
          maxLength={200}
          onChange={(event) => set("name")(event.target.value)}
          error={errors.name}
          required
        />
        <SelectField
          label="Gender"
          value={fields.gender}
          onChange={(event) => set("gender")(event.target.value)}
        >
          <option value="">Choose…</option>
          {GENDERS.map((gender) => (
            <option key={gender} value={gender}>
              {gender}
            </option>
          ))}
        </SelectField>
        <DateField
          label="Date of Birth"
          value={fields.dateOfBirth}
          onChange={set("dateOfBirth")}
          error={errors.dateOfBirth}
        />
        <TextField
          label="Age"
          type="number"
          inputMode="numeric"
          min={0}
          max={AGE_MAX}
          value={computedAge === null ? fields.age : String(computedAge)}
          disabled={computedAge !== null}
          onChange={(event) => set("age")(event.target.value)}
          error={errors.age}
          supportingText={
            computedAge === null ? "In years, if the Date of Birth isn't known." : "From the Date of Birth."
          }
        />
        <TextArea
          label="Address"
          className="medium:col-span-2"
          rows={2}
          value={fields.address}
          maxLength={500}
          onChange={(event) => set("address")(event.target.value)}
        />
        <SelectField
          label="State"
          value={fields.state}
          onChange={(event) => set("state")(event.target.value)}
          supportingText="From Master → States."
        >
          <option value="">Choose a state…</option>
          {stateNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Pin"
          inputMode="numeric"
          value={fields.pin}
          maxLength={6}
          onChange={(event) => set("pin")(event.target.value)}
          error={errors.pin}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-label-large text-on-surface">Hearing Date and Time</legend>
        {rows.map((row, index) => (
          <div key={row.key} className="flex flex-wrap items-start gap-3">
            <DateField
              label={`Date ${String(index + 1)}`}
              className="min-w-44 flex-1"
              value={row.date}
              onChange={(date) => setRow(row.key, { date })}
            />
            <TextField
              label={`Time ${String(index + 1)}`}
              type="time"
              className="min-w-36 flex-1"
              value={row.time}
              onChange={(event) => setRow(row.key, { time: event.target.value })}
            />
            <IconButton
              icon="delete"
              label={`Remove hearing ${String(index + 1)}`}
              className="mt-2"
              onClick={() =>
                setRows((current) =>
                  current.length > 1 ? current.filter((other) => other.key !== row.key) : [newRow()],
                )
              }
            />
          </div>
        ))}
        {errors.hearings ? (
          <p role="alert" className="text-body-small text-error">
            {errors.hearings}
          </p>
        ) : null}
        <div>
          <Button
            type="button"
            variant="text"
            icon="add"
            onClick={() => setRows((current) => [...current, newRow()])}
          >
            Add a hearing
          </Button>
        </div>
      </fieldset>

      <ErrorNotice
        error={mutation.error}
        title={editing ? "Couldn't save the witness" : "Couldn't add the witness"}
      />
      <div className="flex justify-end gap-2">
        {editing ? (
          <Button type="button" variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" icon={editing ? "check" : "personAdd"} isLoading={mutation.isPending}>
          {editing ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  );
}
