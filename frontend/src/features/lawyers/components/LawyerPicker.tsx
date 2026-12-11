import { MultiSelectField } from "@/shared/components/MultiSelectField";
import type { CaseLawyer } from "../types";

type LawyerPickerProps = {
  label: string;
  /** Names in Master -> Advocates. */
  names: string[];
  value: CaseLawyer[];
  onChange: (lawyers: CaseLawyer[]) => void;
};

/**
 * One side's lawyers on a case, as chips in a searchable multi-select of Master -> Advocates
 * (in the order added). A chip can be marked inactive (no longer appearing for that side;
 * kept, struck through, for the record) or removed. Names on the case that are not in the
 * master (typed in before it existed) stay offered, so they are kept.
 */
export function LawyerPicker({ label, names, value, onChange }: LawyerPickerProps) {
  const known = new Set(names.map((name) => name.toLowerCase()));
  const options = [
    ...names,
    ...value.map((lawyer) => lawyer.name).filter((name) => !known.has(name.toLowerCase())),
  ].map((name) => ({ value: name, label: name }));
  const byName = new Map(value.map((lawyer) => [lawyer.name, lawyer]));
  const inactive = value.filter((lawyer) => !lawyer.is_active).map((lawyer) => lawyer.name);

  return (
    <MultiSelectField
      label={label}
      options={options}
      selected={value.map((lawyer) => lawyer.name)}
      onChange={(picked) => onChange(picked.map((name) => byName.get(name) ?? { name, is_active: true }))}
      inactive={inactive}
      onToggleInactive={(name) =>
        onChange(
          value.map((lawyer) =>
            lawyer.name === name ? { ...lawyer, is_active: !lawyer.is_active } : lawyer,
          ),
        )
      }
      hasSelectAll={false}
      isKeepingPickOrder
      placeholder="Choose advocates…"
      supportingText={
        names.length === 0
          ? "No advocates yet: an admin adds them under Master → Advocates."
          : inactive.length
            ? "Struck-through names are inactive: no longer appearing for this side."
            : "From Master → Advocates. The person icon on a name marks them inactive on this case."
      }
    />
  );
}
