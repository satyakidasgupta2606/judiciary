import { useState, type SyntheticEvent } from "react";
import { useCase } from "@/features/cases/hooks";
import type { Case } from "@/features/cases/types";
import { useJudges } from "@/features/judges/hooks";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { MultiSelectField } from "@/shared/components/MultiSelectField";
import { Notice } from "@/shared/components/Notice";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { useMeta } from "@/shared/hooks/useMeta";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { cn } from "@/shared/lib/cn";
import { formatShortDate, formatTime } from "../dates";
import { useScheduleHearing, useUpdateHearing } from "../hooks";
import type { CauselistType, Hearing, HearingUpdate } from "../types";
import { CaseField } from "./CaseField";

const DEFAULT_CAUSELIST_TYPES: CauselistType[] = [
  "Miscellaneous",
  "Regular",
  "Single Judge",
  "Chamber",
  "Review/Curative",
];
const DEFAULT_DURATION = { min: 5, max: 480, default: 30 };

type FieldErrors = Partial<Record<"case" | "courtNo" | "time" | "duration" | "judges", string>>;

/** Active advocates on one side, as copied onto the hearing. */
const listAdvocates = (lawyers: Case["petitioner_lawyers"]) =>
  lawyers.filter((lawyer) => lawyer.is_active).map((lawyer) => lawyer.name);

type Details = { court: string; petitioners: string[]; respondents: string[] };

const fromCase = (item: Case): Details => ({
  court: item.court,
  petitioners: listAdvocates(item.petitioner_lawyers),
  respondents: listAdvocates(item.respondent_lawyers),
});

/** The case's court and advocates: shown, not edited (they are changed on the case). */
function CaseDetails({ details, className }: { details: Details | null; className?: string }) {
  const rows = [
    { term: "Court", value: details?.court ?? "" },
    { term: "Petitioner's Advocates", value: details?.petitioners.join(", ") ?? "" },
    { term: "Respondent's Advocates", value: details?.respondents.join(", ") ?? "" },
  ];
  return (
    <section
      aria-label="From the case"
      className={cn("rounded-medium border border-outline-variant px-4 py-3", className)}
    >
      <dl className="grid gap-3 medium:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)]">
        {rows.map(({ term, value }) => (
          <div key={term} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-body-small text-on-surface-variant">{term}</dt>
            <dd className={cn("text-body-large", !value && "text-on-surface-variant")}>
              {value || (details ? "—" : "From the case")}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type HearingFormProps = {
  /** The date to schedule on (ignored when editing: the date moves with Reschedule). */
  date: string;
  /** The hearing being edited; omitted to schedule a new one. */
  editing?: Hearing;
  /** After saving an edit, or on Cancel. */
  onDone?: () => void;
};

/**
 * Schedule a case on `date`, or edit a scheduled hearing. The case is picked from the saved
 * cases (fixed when editing); its court and advocates show read-only and are copied on when
 * saved. After scheduling, the court no, time, bench and cause list stay for the next case.
 */
export function HearingForm({ date, editing, onDone }: HearingFormProps) {
  const meta = useMeta();
  const judges = useJudges();
  const schedule = useScheduleHearing();
  const update = useUpdateHearing();
  const mutation = editing ? update : schedule;
  const showSnackbar = useSnackbar();
  const causelistTypes = (meta.data?.causelist_types ?? DEFAULT_CAUSELIST_TYPES) as CauselistType[];
  const duration = meta.data?.hearing_duration_minutes ?? DEFAULT_DURATION;
  // Editing: the case as it is now (its court and advocates are taken afresh on saving).
  const editedCase = useCase(editing?.case_id ?? "", { isEnabled: Boolean(editing?.case_id) });

  const [picked, setPicked] = useState<Case | null>(null);
  const [courtNo, setCourtNo] = useState(editing?.court_no ?? "");
  const [time, setTime] = useState(editing?.start_time ?? "10:30");
  const [minutes, setMinutes] = useState(String(editing?.duration_minutes ?? duration.default));
  const [judgeIds, setJudgeIds] = useState<string[]>(editing?.judges.map((judge) => judge.id) ?? []);
  const [leadId, setLeadId] = useState<string | null>(
    editing?.judges.find((judge) => judge.is_lead)?.id ?? null,
  );
  // A lead taken off the bench is no longer the lead.
  const lead = leadId && judgeIds.includes(leadId) ? leadId : null;
  const [causelistType, setCauselistType] = useState<CauselistType>(
    (editing?.causelist_type as CauselistType | undefined) ?? "Miscellaneous",
  );
  const [errors, setErrors] = useState<FieldErrors>({});

  const details: Details | null = editing
    ? editedCase.data
      ? fromCase(editedCase.data)
      : {
          court: editing.court,
          petitioners: editing.petitioner_advocates,
          respondents: editing.respondent_advocates,
        }
    : picked
      ? fromCase(picked)
      : null;
  // The bench comes from the case's court (all judges for a case with no court recorded).
  const court = details?.court ?? "";
  const benchJudges = (judges.data ?? []).filter((judge) => !court || judge.court === court);
  // A judge on the bench but no longer in the master stays listed, by the name kept on the hearing.
  const departed = (editing?.judges ?? []).filter(
    (judge) => !judges.data?.some((item) => item.id === judge.id),
  );
  const judgeOptions = [
    ...benchJudges.map((judge) => ({ value: judge.id, label: judge.name })),
    ...departed.map((judge) => ({ value: judge.id, label: judge.name })),
  ];

  function pickCase(next: Case | null) {
    setPicked(next);
    setErrors((current) => ({ ...current, case: "" })); // "" shows no error
    if (next?.court) {
      const inCourt = new Set(
        (judges.data ?? []).filter((judge) => judge.court === next.court).map((judge) => judge.id),
      );
      setJudgeIds((current) => current.filter((judgeId) => inCourt.has(judgeId)));
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const durationMinutes = Number(minutes);
    const found: FieldErrors = {};
    if (!editing && !picked) found.case = "Pick the case.";
    if (!courtNo.trim()) found.courtNo = "Court No is required.";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) found.time = "Pick a time.";
    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes < duration.min ||
      durationMinutes > duration.max
    ) {
      found.duration = `${duration.min} to ${duration.max} minutes.`;
    }
    if (!judgeIds.length) found.judges = "Pick at least one judge.";
    setErrors(found);
    if (Object.keys(found).length) return;
    const fields: HearingUpdate = {
      court_no: courtNo.trim(),
      start_time: time,
      duration_minutes: durationMinutes,
      judge_ids: judgeIds,
      lead_judge_id: lead,
      causelist_type: causelistType,
    };
    if (editing) {
      update.mutate(
        { id: editing.id, body: fields },
        {
          onSuccess: (saved) => {
            showSnackbar(`${saved.case_no} saved`);
            onDone?.();
          },
        },
      );
    } else if (picked) {
      schedule.mutate(
        { ...fields, case_id: picked.id, hearing_date: date },
        {
          onSuccess: (saved) => {
            showSnackbar(`${saved.case_no} scheduled at ${formatTime(saved.start_time)}`);
            setPicked(null);
          },
        },
      );
    }
  }

  const noJudgesText = court
    ? `No ${court} judges in Master → Judges yet.`
    : "No judges in Master → Judges yet.";

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
      {editing ? (
        <p className="text-body-medium text-on-surface-variant">
          <span className="text-title-medium text-on-surface">{editing.case_no}</span> on{" "}
          {formatShortDate(editing.hearing_date)}. To change the date, use Reschedule.
        </p>
      ) : (
        <h3 className="text-title-small">Schedule a case</h3>
      )}
      {judges.isSuccess && !benchJudges.length ? (
        <Notice tone="warning" title="No judges to pick">
          {noJudgesText} Ask an admin to add them first.
        </Notice>
      ) : null}
      <div className="grid gap-3 medium:grid-cols-2 expanded:grid-cols-3">
        {editing ? null : <CaseField value={picked} onChange={pickCase} error={errors.case} />}
        <SelectField
          label="Causelist Type"
          value={causelistType}
          onChange={(event) => setCauselistType(event.target.value as CauselistType)}
          required
        >
          {causelistTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Court No"
          value={courtNo}
          maxLength={20}
          onChange={(event) => setCourtNo(event.target.value)}
          error={errors.courtNo}
          supportingText="e.g. 1"
          required
        />
        <CaseDetails details={details} className="medium:col-span-2 expanded:col-span-3" />
        <TextField
          label="Time"
          type="time"
          value={time}
          onChange={(event) => setTime(event.target.value)}
          error={errors.time}
          required
        />
        <TextField
          label="Duration (minutes)"
          type="number"
          inputMode="numeric"
          min={duration.min}
          max={duration.max}
          step={5}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          error={errors.duration}
          required
        />
        <MultiSelectField
          label="Judges"
          className="medium:col-span-2 expanded:col-span-3"
          required
          options={judgeOptions}
          selected={judgeIds}
          onChange={setJudgeIds}
          lead={lead}
          onSetLead={setLeadId}
          leadLabel="Lead Judge"
          error={errors.judges}
          placeholder={judges.isPending ? "Loading judges…" : "Pick the bench…"}
          supportingText={`${court ? `${court} judges` : "Judges"}, from Master → Judges. The star on a judge makes them the Lead Judge.`}
        />
      </div>
      <ErrorNotice
        error={mutation.error ?? judges.error}
        title={editing ? "Couldn't save the hearing" : "Couldn't schedule the case"}
      />
      <div className="flex justify-end gap-2">
        {editing ? (
          <Button type="button" variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" icon={editing ? "check" : "add"} isLoading={mutation.isPending}>
          {editing ? "Save" : "Schedule"}
        </Button>
      </div>
    </form>
  );
}
