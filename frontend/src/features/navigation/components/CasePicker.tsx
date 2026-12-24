import { useState } from "react";
import { useNavigate } from "react-router";
import { ComboBoxField } from "@/shared/components/ComboBoxField";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useCase, useCases } from "@/features/cases/hooks";
import { storeCurrentCaseId, useCurrentCaseId, useCurrentCaseSection } from "../currentCase";

type CasePickerProps = { variant?: "field" | "bar"; className?: string };

/**
 * "Current case": the case Documents, Ask AI, Embed/Manage and the Case menu work on. A search
 * box, not a list of every case (there can be hundreds): type part of the number, name, a party
 * or an advocate, then pick. `bar` is the compact form for the top app bar.
 */
export function CasePicker({ variant = "field", className }: CasePickerProps) {
  const navigate = useNavigate();
  const caseId = useCurrentCaseId();
  const section = useCurrentCaseSection();
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query.trim());
  // Nothing is listed until something is typed.
  const cases = useCases(search, { isEnabled: search.length > 0 });
  const found = search ? (cases.data?.pages.flatMap((page) => page.items) ?? []) : [];
  const current = useCase(caseId ?? "", { isEnabled: Boolean(caseId) });
  const currentLabel = current.data
    ? `${current.data.case_number}${current.data.short_case_name ? ` · ${current.data.short_case_name}` : ""}`
    : (caseId ?? null);

  return (
    <ComboBoxField
      label="Current case"
      variant={variant === "bar" ? "bar" : "filled"}
      {...(className ? { className } : {})}
      placeholder="Type a case number, name, party or advocate."
      query={query}
      onQueryChange={setQuery}
      options={found.map((item) => ({
        value: item.id,
        label: item.case_number,
        description: [item.short_case_name || item.case_name, item.court].filter(Boolean).join(" · "),
      }))}
      selectedLabel={currentLabel}
      onSelect={(nextId) => {
        storeCurrentCaseId(nextId);
        // Stay on the same section when switching cases; otherwise open the case.
        const base = `/cases/${encodeURIComponent(nextId)}`;
        void navigate(section ? `${base}/${section}` : base);
      }}
      isLoading={Boolean(search) && cases.isFetching}
      emptyText="Type a case number, name, party or advocate."
      footer={cases.hasNextPage ? "Showing the first matches. Keep typing to narrow the list." : undefined}
    />
  );
}
