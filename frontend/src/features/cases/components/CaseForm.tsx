import { useId, useState, type ReactNode, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Notice } from "@/shared/components/Notice";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useMeta } from "@/shared/hooks/useMeta";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { ApiError } from "@/shared/lib/apiError";
import { getFormText } from "@/shared/lib/form";
import { LawyerPicker } from "@/features/lawyers/components/LawyerPicker";
import { useLawyers } from "@/features/lawyers/hooks";
import type { CaseLawyer } from "@/features/lawyers/types";
import { useCreateCase, useUpdateCase } from "../hooks";
import type { Case, CaseUpdate, Court } from "../types";

type FieldErrors = Partial<Record<"case_number" | "short_case_name", string>>;
const DEFAULT_COURTS = ["Supreme Court", "High Court", "District Court"];

type CaseFormProps = { existingCase?: Case; onSaved: (saved: Case) => void; onCancel?: () => void };

export function CaseForm({ existingCase, onSaved, onCancel }: CaseFormProps) {
  const meta = useMeta();
  const createCase = useCreateCase();
  const updateCase = useUpdateCase(existingCase?.id ?? "");
  const mutation = existingCase ? updateCase : createCase;
  const showSnackbar = useSnackbar();
  const [errors, setErrors] = useState<FieldErrors>({});
  const lawyers = useLawyers();
  const lawyerNames = (lawyers.data ?? []).map((lawyer) => lawyer.name);
  const [petitionerLawyers, setPetitionerLawyers] = useState<CaseLawyer[]>(
    existingCase?.petitioner_lawyers ?? [],
  );
  const [respondentLawyers, setRespondentLawyers] = useState<CaseLawyer[]>(
    existingCase?.respondent_lawyers ?? [],
  );
  const shortNameMaxChars = meta.data?.short_case_name_max_chars ?? 15;
  const courts = meta.data?.courts ?? DEFAULT_COURTS;

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: CaseUpdate = {
      court: getFormText(form, "court") as Court,
      case_name: getFormText(form, "case_name"),
      short_case_name: getFormText(form, "short_case_name"),
      petitioners: getFormText(form, "petitioners"),
      petitioner_lawyers: petitionerLawyers,
      respondents: getFormText(form, "respondents"),
      respondent_lawyers: respondentLawyers,
      key_issues: getFormText(form, "key_issues")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      case_description: getFormText(form, "case_description"),
    };
    const caseNumber = existingCase?.case_number ?? getFormText(form, "case_number");
    const nextErrors: FieldErrors = {};
    if (!caseNumber) nextErrors.case_number = "Case Number is required.";
    if (!body.short_case_name) nextErrors.short_case_name = "Short Case Name is required.";
    else if (body.short_case_name.length > shortNameMaxChars)
      nextErrors.short_case_name = `Up to ${shortNameMaxChars} characters.`;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const handleSaved = (saved: Case) => {
      showSnackbar(`Case ${saved.case_number} saved`);
      onSaved(saved);
    };
    if (existingCase) updateCase.mutate(body, { onSuccess: handleSaved });
    else createCase.mutate({ ...body, case_number: caseNumber }, { onSuccess: handleSaved });
  }

  const isConflict = mutation.error instanceof ApiError && mutation.error.status === 409;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <FormSection title="Case" description="How the case is identified and filed.">
        <TextField
          label="Case Number"
          name="case_number"
          defaultValue={existingCase?.case_number ?? ""}
          readOnly={Boolean(existingCase)}
          placeholder="e.g. WP(C) 123/2024"
          supportingText={
            existingCase
              ? "The Case Number identifies the case and cannot be changed."
              : "e.g. WP(C) 123/2024"
          }
          error={errors.case_number}
          required
        />
        <SelectField label="Court" name="court" defaultValue={existingCase?.court || courts[0]} required>
          {courts.map((court) => (
            <option key={court} value={court}>
              {court}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Case Name"
          name="case_name"
          defaultValue={existingCase?.case_name ?? ""}
          placeholder="e.g. Association for Democratic Reforms v. Election Commission of India"
        />
        <TextField
          label="Short Case Name"
          name="short_case_name"
          defaultValue={existingCase?.short_case_name ?? ""}
          maxLength={shortNameMaxChars}
          placeholder="e.g. SIR"
          supportingText={`Up to ${shortNameMaxChars} characters, shown on case cards.`}
          error={errors.short_case_name}
          required
        />
      </FormSection>

      <FormSection
        title="Parties"
        description="Parties: one name per line. Lawyers: choose from Master → Advocates; mark one inactive when they no longer appear for that side."
      >
        <TextArea
          label="Petitioners"
          name="petitioners"
          rows={3}
          defaultValue={existingCase?.petitioners ?? ""}
        />
        <LawyerPicker
          label="Lawyers (Petitioners)"
          names={lawyerNames}
          value={petitionerLawyers}
          onChange={setPetitionerLawyers}
        />
        <TextArea
          label="Respondents"
          name="respondents"
          rows={3}
          defaultValue={existingCase?.respondents ?? ""}
        />
        <LawyerPicker
          label="Lawyers (Respondents)"
          names={lawyerNames}
          value={respondentLawyers}
          onChange={setRespondentLawyers}
        />
      </FormSection>

      <FormSection
        title="Issues and description"
        description="What the court has to decide, and the background."
      >
        <TextArea
          className="expanded:col-span-2"
          label="Key Issues"
          name="key_issues"
          rows={4}
          defaultValue={(existingCase?.key_issues ?? []).join("\n")}
          placeholder={
            "Whether the petition is maintainable\nWhether principles of natural justice were followed"
          }
          supportingText="Enter each issue on its own line."
        />
        <TextArea
          className="expanded:col-span-2"
          label="Case Description"
          name="case_description"
          rows={5}
          defaultValue={existingCase?.case_description ?? ""}
        />
      </FormSection>

      {isConflict ? (
        <Notice tone="warning" title={(mutation.error as ApiError).message} />
      ) : (
        <ErrorNotice error={mutation.error} title="Could not save the case" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-body-small text-on-surface-variant">* Required</p>
        {onCancel ? (
          <Button variant="text" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" icon="save" isLoading={mutation.isPending}>
          {existingCase ? "Save case details" : "Create case"}
        </Button>
      </div>
    </form>
  );
}

/** A titled group of fields on an outlined card (filled fields need a lighter surface): two columns on expanded windows. */
function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <Card variant="outlined" className="flex flex-col gap-4">
      <div>
        <h3 id={headingId} className="text-title-medium">
          {title}
        </h3>
        <p className="text-body-medium text-on-surface-variant">{description}</p>
      </div>
      <div role="group" aria-labelledby={headingId} className="grid gap-4 expanded:grid-cols-2">
        {children}
      </div>
    </Card>
  );
}
