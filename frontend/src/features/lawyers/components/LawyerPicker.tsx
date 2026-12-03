import { useId, useState } from "react";
import { Button } from "@/shared/components/Button";
import { IconButton } from "@/shared/components/IconButton";
import { SelectField } from "@/shared/components/SelectField";
import type { CaseLawyer } from "../types";
import { ScrollingRow, ScrollingRows } from "@/shared/components/ScrollingRows";

type LawyerPickerProps = {
  label: string;
  /** Names in Master -> Advocates. */
  names: string[];
  value: CaseLawyer[];
  onChange: (lawyers: CaseLawyer[]) => void;
};

/**
 * One side's lawyers on a case: pick from Master -> Advocates and add; each row can be marked
 * inactive (no longer appearing for that side; kept, greyed, for the record) or deleted.
 */
export function LawyerPicker({ label, names, value, onChange }: LawyerPickerProps) {
  const headingId = useId();
  const [choice, setChoice] = useState("");
  const chosen = new Set(value.map((lawyer) => lawyer.name.toLowerCase()));
  const available = names.filter((name) => !chosen.has(name.toLowerCase()));
  const picked = available.includes(choice) ? choice : "";

  const add = () => {
    if (!picked) return;
    onChange([...value, { name: picked, is_active: true }]);
    setChoice("");
  };
  const toggle = (name: string) =>
    onChange(
      value.map((lawyer) => (lawyer.name === name ? { ...lawyer, is_active: !lawyer.is_active } : lawyer)),
    );
  const remove = (name: string) => onChange(value.filter((lawyer) => lawyer.name !== name));

  return (
    <fieldset className="flex flex-col gap-2" aria-labelledby={headingId}>
      <legend id={headingId} className="text-title-small text-on-surface">
        {label}
      </legend>
      <div className="flex items-start gap-2">
        <SelectField
          label={`Add to ${label}`}
          className="flex-1"
          value={picked}
          onChange={(event) => setChoice(event.target.value)}
          supportingText={
            names.length === 0
              ? "No advocates yet: an admin adds them under Master → Advocates."
              : available.length === 0
                ? "Every advocate in Master → Advocates is already listed here."
                : undefined
          }
        >
          <option value="">Choose an advocate…</option>
          {available.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>
        <Button
          type="button"
          variant="tonal"
          icon="personAdd"
          className="mt-2"
          disabledReason={picked ? null : "Choose an advocate first"}
          onClick={add}
        >
          Add
        </Button>
      </div>
      {value.length ? (
        <ScrollingRows label={label}>
          {value.map((lawyer) => (
            <ScrollingRow key={lawyer.name} isMuted={!lawyer.is_active}>
              <span className={lawyer.is_active ? "flex-1 truncate" : "flex-1 truncate line-through"}>
                {lawyer.name}
              </span>
              {lawyer.is_active ? null : <span className="text-label-medium">Inactive</span>}
              <IconButton
                icon={lawyer.is_active ? "personOff" : "howToReg"}
                label={lawyer.is_active ? `Mark ${lawyer.name} inactive` : `Mark ${lawyer.name} active again`}
                onClick={() => toggle(lawyer.name)}
              />
              <IconButton icon="delete" label={`Remove ${lawyer.name}`} onClick={() => remove(lawyer.name)} />
            </ScrollingRow>
          ))}
        </ScrollingRows>
      ) : (
        <p className="text-body-small text-on-surface-variant">No lawyers listed yet.</p>
      )}
    </fieldset>
  );
}
