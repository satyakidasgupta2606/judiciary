import type { ReactNode } from "react";
import { Icon } from "@/shared/components/Icon";

/** A small labelled dropdown for a busy row of buttons: "To ▾ Kapil Sibal". */
export function CompactSelect({
  label,
  value,
  onChange,
  disabled = false,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="relative inline-flex h-10 max-w-56 items-center gap-1 rounded-full border border-outline pr-8 pl-3 text-label-large text-on-surface-variant focus-within:outline-2 focus-within:outline-primary">
      <span>{label}</span>
      <select
        className="min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent text-on-surface outline-none disabled:cursor-not-allowed"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      <Icon
        name="keyboardArrowDown"
        className="pointer-events-none absolute right-2 size-5 text-on-surface-variant"
      />
    </label>
  );
}
