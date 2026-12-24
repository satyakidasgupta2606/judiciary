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
import { checkParty, EMPTY_PARTY, isBlankParty, type PartyRow, toCaseParty } from "../parties";
import { PartyDetailsField } from "./PartyDetailsField";
import { LawyerPicker } from "@/features/lawyers/components/LawyerPicker";
import { useLawyers } from "@/features/lawyers/hooks";
import type { CaseLawyer } from "@/features/lawyers/types";
import { useCreateCase, useUpdateCase } from "../hooks";
import type { Case, CaseUpdate, Court } from "../types";

type FieldErrors = Partial<Record<"case_number" | "short_case_name", string>>;
const DEFAULT_COURTS = ["Supreme Court", "High Court", "District Court"];

type CaseFormProps = {
  existingCase?: Case;
  onSaved: (saved: Case) => void;
  onCancel?: () => void;
  /** Lets a button elsewhere submit the form (New Writ Petition's Create Petition). */
  formId?: string;
  /** False: no Save button of its own (another button submits it). */
  hasActions?: boolean;
  /**
   * A case not filed yet (New Writ Petition): no Case Number, Case Name or Short Case Name to ask
   * for, so a draft number, the parties' names and "Draft W.P." are used instead.
   */
  isDraft?: boolean;
};

const DRAFT_SHORT_NAME = "Draft W.P.";

/** A draft case's number: unique to the second, e.g. "Draft W.P. 20261223-215612". */
function buildDraftCaseNumber(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `${DRAFT_SHORT_NAME} ${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

/** "First petitioner v. First respondent" from the party lines (or a plain label). */
function buildDraftCaseName(petitioners: string, respondents: string): string {
  const first = (text: string) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const [petitioner, respondent] = [first(petitioners), first(respondents)];
  return petitioner && respondent ? `${petitioner} v. ${respondent}` : "Draft writ petition";
}

export function CaseForm({
  existingCase,
  onSaved,
  onCancel,
  formId,
  hasActions = true,
  isDraft = false,
}: CaseFormProps) {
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
  const [petitionerRows, setPetitionerRows] = useState<PartyRow[]>([{ ...EMPTY_PARTY }]);
  const [respondentRows, setRespondentRows] = useState<PartyRow[]>([{ ...EMPTY_PARTY }]);
  const [partyErrors, setPartyErrors] = useState<{
    petitioner: (string | null)[];
    respondent: (string | null)[];
  }>({
    petitioner: [],
    respondent: [],
  });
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
    if (isDraft) {
      // Each party on its own row of details; the names also fill the usual party lists.
      const petitioners = petitionerRows.filter((row) => !isBlankParty(row));
      const respondents = respondentRows.filter((row) => !isBlankParty(row));
      const found = {
        petitioner: petitionerRows.map((row) => (isBlankParty(row) ? null : checkParty(row))),
        respondent: respondentRows.map((row) => (isBlankParty(row) ? null : checkParty(row))),
      };
      setPartyErrors(found);
      if ([...found.petitioner, ...found.respondent].some(Boolean)) return;
      body.petitioner_details = petitioners.map(toCaseParty);
      body.respondent_details = respondents.map(toCaseParty);
      body.petitioners = petitioners.map((row) => row.name.trim()).join("\n");
      body.respondents = respondents.map((row) => row.name.trim()).join("\n");
      body.case_name = buildDraftCaseName(body.petitioners, body.respondents);
      body.short_case_name = DRAFT_SHORT_NAME;
    }
    const caseNumber = isDraft
      ? buildDraftCaseNumber(new Date())
      : (existingCase?.case_number ?? getFormText(form, "case_number"));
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
    <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <FormSection
        title="Case"
        description={
          isDraft
            ? "The court the petition will be filed in. It is saved as a draft case: numbered “Draft W.P.” with the date and time, and named after the first petitioner and respondent."
            : "How the case is identified and filed."
        }
      >
        {isDraft ? null : (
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
        )}
        <SelectField label="Court" name="court" defaultValue={existingCase?.court || courts[0]} required>
          {courts.map((court) => (
            <option key={court} value={court}>
              {court}
            </option>
          ))}
        </SelectField>
        {isDraft ? null : (
          <>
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
          </>
        )}
      </FormSection>

      <FormSection
        title="Parties"
        description={
          isDraft
            ? "Each petitioner and respondent with their details, for the Memo of Parties; only the name is required. Advocate: choose from Master → Advocates."
            : "Parties: one name per line. Lawyers: choose from Master → Advocates; mark one inactive when they no longer appear for that side."
        }
      >
        {isDraft ? (
          <div className="expanded:col-span-2">
            <PartyDetailsField
              side="Petitioner"
              rows={petitionerRows}
              onChange={setPetitionerRows}
              errors={partyErrors.petitioner}
            />
          </div>
        ) : (
          <TextArea
            label="Petitioners"
            name="petitioners"
            rows={3}
            defaultValue={existingCase?.petitioners ?? ""}
          />
        )}
        <LawyerPicker
          label={isDraft ? "Advocate (Petitioners)" : "Lawyers (Petitioners)"}
          names={lawyerNames}
          value={petitionerLawyers}
          onChange={setPetitionerLawyers}
        />
        {isDraft ? (
          <div className="expanded:col-span-2">
            <PartyDetailsField
              side="Respondent"
              rows={respondentRows}
              onChange={setRespondentRows}
              errors={partyErrors.respondent}
            />
          </div>
        ) : (
          <TextArea
            label="Respondents"
            name="respondents"
            rows={3}
            defaultValue={existingCase?.respondents ?? ""}
          />
        )}
        {/* A draft petition: the respondents' advocates aren't known before filing. */}
        {isDraft ? null : (
          <LawyerPicker
            label="Lawyers (Respondents)"
            names={lawyerNames}
            value={respondentLawyers}
            onChange={setRespondentLawyers}
          />
        )}
      </FormSection>

      {/* A draft petition: the issues and background come from the input documents. */}
      {isDraft ? null : (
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
      )}

      {isConflict ? (
        <Notice tone="warning" title={(mutation.error as ApiError).message} />
      ) : (
        <ErrorNotice error={mutation.error} title="Could not save the case" />
      )}
      <div className={hasActions ? "flex flex-wrap items-center gap-2" : "hidden"}>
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
