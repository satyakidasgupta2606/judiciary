import { useState } from "react";
import { useCases } from "@/features/cases/hooks";
import type { Case } from "@/features/cases/types";
import { ComboBoxField } from "@/shared/components/ComboBoxField";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";

type CaseFieldProps = {
  value: Case | null;
  onChange: (picked: Case | null) => void;
  error?: string | undefined;
  className?: string;
  label?: string;
  required?: boolean;
  supportingText?: string;
};

/** Case No: search the saved cases (number, name, parties, advocates) and pick one. */
export function CaseField({
  value,
  onChange,
  error,
  className,
  label = "Case No",
  required = true,
  supportingText = "Search by case number, name, party or advocate.",
}: CaseFieldProps) {
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query.trim());
  const cases = useCases(search);
  const found = cases.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ComboBoxField
      label={label}
      required={required}
      query={query}
      onQueryChange={setQuery}
      options={found.map((item) => ({
        value: item.id,
        label: item.case_number,
        description: [item.short_case_name || item.case_name, item.court].filter(Boolean).join(" · "),
      }))}
      selectedLabel={value?.case_number ?? null}
      onSelect={(caseId) => onChange(found.find((item) => item.id === caseId) ?? null)}
      onClear={() => onChange(null)}
      isLoading={cases.isFetching}
      footer={cases.hasNextPage ? "Showing the first matches. Keep typing to narrow the list." : undefined}
      supportingText={supportingText}
      error={error}
      placeholder="Search cases…"
      {...(className ? { className } : {})}
    />
  );
}
