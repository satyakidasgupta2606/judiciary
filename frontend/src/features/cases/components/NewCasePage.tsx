import { useNavigate } from "react-router";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { encodeSegment } from "@/shared/lib/api";
import { CaseForm } from "./CaseForm";

export function NewCasePage() {
  const navigate = useNavigate();
  return (
    <div className="flex max-w-5xl flex-col gap-6 pt-4">
      <SectionHeader
        title="New case"
        supportingText="Its folders (Orders, Acts, Writ Petition, …) are created as soon as it is saved."
      />
      <CaseForm
        onSaved={(saved) => void navigate(`/cases/${encodeSegment(saved.id)}`)}
        onCancel={() => void navigate(-1)}
      />
    </div>
  );
}
