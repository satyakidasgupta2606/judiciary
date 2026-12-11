import type { ProceedingPeople } from "../proceedingPeople";
import { useActiveCase } from "@/features/cases/hooks";
import { useJudges } from "@/features/judges/hooks";
import { DateField } from "@/shared/components/DateField";
import { MultiSelectField } from "@/shared/components/MultiSelectField";

const toOptions = (names: string[]) => [...new Set(names)].map((name) => ({ value: name, label: name }));

/** The hearing date, judges (Master -> Judges, the case's court first) and each side's
 *  advocates (the case's own). */
export function ProceedingPeopleFields({
  value,
  onChange,
}: {
  value: ProceedingPeople;
  onChange: (value: ProceedingPeople) => void;
}) {
  const legalCase = useActiveCase();
  const judges = useJudges();
  const all = judges.data ?? [];
  const ofThisCourt = all.filter((judge) => judge.court === legalCase.court);
  const judgeNames = (ofThisCourt.length ? ofThisCourt : all).map((judge) => judge.name);
  const petitioners = legalCase.petitioner_lawyers.map((lawyer) => lawyer.name);
  const respondents = legalCase.respondent_lawyers.map((lawyer) => lawyer.name);

  return (
    <div className="flex flex-col gap-3">
      <div className="max-w-xs">
        <DateField
          label="Hearing date"
          value={value.hearingDate}
          onChange={(hearingDate) => onChange({ ...value, hearingDate })}
          supportingText={value.hearingDate ? "" : "Empty: read from the document's text."}
        />
      </div>
      <div className="grid gap-3 medium:grid-cols-3">
        <MultiSelectField
          label="Judges"
          options={toOptions(judgeNames)}
          selected={value.judges}
          onChange={(names) => onChange({ ...value, judges: names })}
          hasSelectAll={false}
          isKeepingPickOrder
          placeholder={judgeNames.length ? "Choose…" : "None in Master → Judges"}
        />
        <MultiSelectField
          label="For the petitioner"
          options={toOptions(petitioners)}
          selected={value.petitionerAdvocates}
          onChange={(names) => onChange({ ...value, petitionerAdvocates: names })}
          hasSelectAll={false}
          placeholder={petitioners.length ? "Choose advocates…" : "No advocates on this case"}
        />
        <MultiSelectField
          label="For the respondent"
          options={toOptions(respondents)}
          selected={value.respondentAdvocates}
          onChange={(names) => onChange({ ...value, respondentAdvocates: names })}
          hasSelectAll={false}
          placeholder={respondents.length ? "Choose advocates…" : "No advocates on this case"}
        />
      </div>
    </div>
  );
}
