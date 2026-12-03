import { useId } from "react";
import { useNavigate } from "react-router";
import { SelectField } from "@/shared/components/SelectField";
import { cn } from "@/shared/lib/cn";
import { useCases } from "@/features/cases/hooks";
import { storeCurrentCaseId, useCurrentCaseId, useCurrentCaseSection } from "../currentCase";

type CasePickerProps = { variant?: "field" | "bar"; className?: string };

/**
 * "Current case": the case Documents, Ask AI, Embed/Manage and the Case menu work on.
 * `bar` is the compact form for the top app bar (label read by screen readers only).
 */
export function CasePicker({ variant = "field", className }: CasePickerProps) {
  const barId = useId();
  const navigate = useNavigate();
  const caseId = useCurrentCaseId();
  const section = useCurrentCaseSection();
  const cases = useCases("");
  const items = cases.data?.pages.flatMap((page) => page.items) ?? [];
  const isCurrentListed = items.some((item) => item.id === caseId);

  const selectProps = {
    value: caseId ?? "",
    disabled: cases.isPending,
    onChange: (event: { target: { value: string } }) => {
      const nextId = event.target.value;
      if (!nextId) return;
      storeCurrentCaseId(nextId);
      // Stay on the same section when switching cases; otherwise open the case.
      const base = `/cases/${encodeURIComponent(nextId)}`;
      void navigate(section ? `${base}/${section}` : base);
    },
  };
  const options = (
    <>
      <option value="" disabled>
        {cases.isPending ? "Loading cases…" : items.length ? "Choose a case" : "No cases yet"}
      </option>
      {caseId && !isCurrentListed && !cases.isPending ? <option value={caseId}>{caseId}</option> : null}
      {items.map((item) => (
        <option key={item.id} value={item.id}>
          {item.case_number}
          {item.short_case_name ? ` · ${item.short_case_name}` : ""}
        </option>
      ))}
    </>
  );

  if (variant === "bar") {
    return (
      <div className={cn("flex items-center", className)}>
        <label htmlFor={barId} className="sr-only">
          Current case
        </label>
        <select
          id={barId}
          {...selectProps}
          className="h-10 max-w-64 min-w-40 truncate rounded-full border border-outline bg-surface px-4 text-label-large text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
        >
          {options}
        </select>
      </div>
    );
  }
  return (
    <SelectField label="Current case" {...(className ? { className } : {})} {...selectProps}>
      {options}
    </SelectField>
  );
}
