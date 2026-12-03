import { SectionHeader } from "@/shared/components/SectionHeader";
import { useActiveCase } from "../hooks";
import { CaseForm } from "./CaseForm";
import { CaseSearch } from "./CaseSearch";

export function CaseDetailsPage() {
  const legalCase = useActiveCase();
  return (
    <div className="flex flex-col gap-6">
      {/* Keyed by case: choosing a result opens it and hides the results again. */}
      <CaseSearch key={legalCase.id} currentCaseId={legalCase.id} />
      <div className="flex flex-col gap-4">
        <SectionHeader title="Case details" level={2} />
        <CaseForm key={legalCase.id} existingCase={legalCase} onSaved={() => undefined} />
      </div>
    </div>
  );
}
