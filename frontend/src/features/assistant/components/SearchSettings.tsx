import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import type { CaseLawyer } from "@/features/lawyers/types";
import { MultiSelectField } from "@/shared/components/MultiSelectField";
import {
  RetrievalSettingsForm,
  RetrievalSummary,
} from "@/features/preferences/components/RetrievalSettingsForm";
import type { Case } from "@/features/cases/types";
import type { Folder } from "@/features/documents/types";
import { MaterialLine } from "./MaterialLine";

type SearchSettingsProps = {
  legalCase: Case;
  folders: Folder[];
  selectedCategories: string[];
  onChangeCategories: (categories: string[]) => void;
};

/** "A; B (no longer appearing: C)", matching what the server sends the assistant. */
function describeLawyers(lawyers: CaseLawyer[]): string {
  const names = (isActive: boolean) =>
    lawyers
      .filter((lawyer) => lawyer.is_active === isActive)
      .map((lawyer) => lawyer.name)
      .join("; ");
  const active = names(true) || "[not provided]";
  const inactive = names(false);
  return inactive ? `${active} (no longer appearing: ${inactive})` : active;
}

function formatCaseBlock(legalCase: Case): string {
  const valueOf = (value: string | undefined) => value || "[not provided]";
  return [
    `Case Number: ${legalCase.case_number}`,
    `Case Name: ${valueOf(legalCase.case_name)}`,
    `Petitioners: ${valueOf(legalCase.petitioners)}`,
    `Lawyers (Petitioners): ${describeLawyers(legalCase.petitioner_lawyers)}`,
    `Respondents: ${valueOf(legalCase.respondents)}`,
    `Lawyers (Respondents): ${describeLawyers(legalCase.respondent_lawyers)}`,
  ].join("\n");
}

/** What the assistant searches and how much context it gets. */
export function SearchSettings(props: SearchSettingsProps) {
  return (
    <div className="flex flex-col gap-3">
      <ExpansionPanel summary="Case details sent to the assistant" icon="article">
        <pre className="overflow-x-auto font-sans text-body-small whitespace-pre-wrap text-on-surface-variant">
          {formatCaseBlock(props.legalCase)}
        </pre>
      </ExpansionPanel>
      <MultiSelectField
        label="Search these document folders for context"
        options={props.folders.map((folder) => ({ value: folder.name, label: folder.label }))}
        selected={props.selectedCategories}
        onChange={props.onChangeCategories}
        placeholder="Choose folders…"
        error={props.selectedCategories.length ? null : "Select at least one folder to ask a question."}
      />
      <MaterialLine caseId={props.legalCase.id} categories={props.selectedCategories} />
      <ExpansionPanel summary={<RetrievalSummary />} icon="tune">
        <RetrievalSettingsForm />
      </ExpansionPanel>
    </div>
  );
}
