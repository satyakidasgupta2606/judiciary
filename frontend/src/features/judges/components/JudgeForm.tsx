import { useCallback, useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { Checkbox } from "@/shared/components/Checkbox";
import { DateField } from "@/shared/components/DateField";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useMeta } from "@/shared/hooks/useMeta";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { PhotoField } from "@/shared/components/PhotoField";
import { KEEP_PHOTO, type PhotoChoice } from "@/shared/lib/photo";
import { judgesApi } from "../api";
import { useAddJudge, useSaveJudgePhoto, useUpdateJudge } from "../hooks";
import type { Judge, JudgeCreate } from "../types";
import { checkJudge, JUDGE_LIMITS, type JudgeFieldErrors } from "../validation";

const DEFAULT_COURTS = ["Supreme Court", "High Court", "District Court"] as const;
type Court = JudgeCreate["court"];

type Fields = {
  name: string;
  court: Court;
  birth: string;
  appointment: string;
  retirement: string;
  about: string;
  isChiefJustice: boolean;
  email: string;
};

function toFields(judge: Judge | null): Fields {
  return {
    name: judge?.name ?? "",
    court: (judge?.court as Court | undefined) ?? "Supreme Court",
    birth: judge?.date_of_birth ?? "",
    appointment: judge?.date_of_appointment ?? "",
    retirement: judge?.date_of_retirement ?? "",
    about: judge?.about ?? "",
    isChiefJustice: judge?.is_chief_justice ?? false,
    email: judge?.email ?? "",
  };
}

type JudgeFormProps = {
  /** The judge being edited, or null to add a new one. */
  editing: Judge | null;
  onDone: () => void;
};

/** Add or edit a judge: Name and Court required; dates optional, in order when given. */
export function JudgeForm({ editing, onDone }: JudgeFormProps) {
  const meta = useMeta();
  const courts = (meta.data?.courts ?? DEFAULT_COURTS) as readonly Court[];
  const addJudge = useAddJudge();
  const updateJudge = useUpdateJudge();
  const mutation = editing ? updateJudge : addJudge;
  const showSnackbar = useSnackbar();
  const [fields, setFields] = useState<Fields>(() => toFields(editing));
  const [errors, setErrors] = useState<JudgeFieldErrors>({});
  const [photo, setPhoto] = useState<PhotoChoice>(KEEP_PHOTO);
  const savePhoto = useSaveJudgePhoto();
  const editingId = editing?.id ?? null;
  const loadPhoto = useCallback(
    (signal: AbortSignal) =>
      editingId
        ? judgesApi.photo(editingId, signal).then(({ blob }) => blob)
        : Promise.reject(new Error("none")),
    [editingId],
  );
  const set = <Key extends keyof Fields>(key: Key, value: Fields[Key]) =>
    setFields((current) => ({ ...current, [key]: value }));

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = fields.name.trim();
    const found = checkJudge(name, fields, fields.email.trim());
    setErrors(found);
    if (Object.keys(found).length) return;
    const body: JudgeCreate = {
      name,
      court: fields.court,
      date_of_birth: fields.birth || null,
      date_of_appointment: fields.appointment || null,
      date_of_retirement: fields.retirement || null,
      about: fields.about.trim(),
      email: fields.email.trim().toLowerCase(),
      is_chief_justice: fields.isChiefJustice,
    };
    const done = (saved: Judge, photoNote = "") => {
      showSnackbar(`${saved.name} ${editing ? "saved" : "added"}${photoNote}`);
      setFields(toFields(null));
      setPhoto(KEEP_PHOTO);
      onDone();
    };
    // The photo goes up once the judge is saved (a new one needs its id first).
    const finish = (saved: Judge) => {
      if (photo.kind === "keep") return done(saved);
      savePhoto.mutate(
        { id: saved.id, choice: photo },
        {
          onSuccess: () => done(saved),
          onError: (error) => done(saved, `, but the photo couldn't be saved: ${error.message}`),
        },
      );
    };
    if (editing) updateJudge.mutate({ id: editing.id, body }, { onSuccess: finish });
    else addJudge.mutate(body, { onSuccess: finish });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
      <h3 className="text-title-small">{editing ? `Edit ${editing.name}` : "Add a judge"}</h3>
      <div className="grid gap-3 medium:grid-cols-2">
        <TextField
          label="Name"
          value={fields.name}
          maxLength={JUDGE_LIMITS.nameMaxChars}
          onChange={(event) => set("name", event.target.value)}
          error={errors.name}
          supportingText="e.g. Justice Surya Kant"
          required
        />
        <SelectField
          label="Court"
          value={fields.court}
          onChange={(event) => set("court", event.target.value as Court)}
          required
        >
          {courts.map((court) => (
            <option key={court} value={court}>
              {court}
            </option>
          ))}
        </SelectField>
        <DateField
          label="Date of Birth"
          value={fields.birth}
          onChange={(value) => set("birth", value)}
          error={errors.birth}
        />
        <DateField
          label="Date of Appointment"
          value={fields.appointment}
          onChange={(value) => set("appointment", value)}
          error={errors.appointment}
        />
        <DateField
          label="Date of Retirement"
          value={fields.retirement}
          onChange={(value) => set("retirement", value)}
          error={errors.retirement}
        />
        <Checkbox
          label="Chief Justice"
          className="self-center"
          checked={fields.isChiefJustice}
          onChange={(event) => set("isChiefJustice", event.target.checked)}
          supportingText={`Chief Justice of the ${fields.court}.`}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="off"
          value={fields.email}
          maxLength={JUDGE_LIMITS.emailMaxChars}
          onChange={(event) => set("email", event.target.value)}
          error={errors.email}
          supportingText="The judge's sign-in email: Court Room lists their hearings as Lead Judge."
        />
        <TextArea
          label="About"
          className="medium:col-span-2"
          rows={3}
          value={fields.about}
          maxLength={JUDGE_LIMITS.aboutMaxChars}
          onChange={(event) => set("about", event.target.value)}
          supportingText="Background, notable judgements, earlier courts…"
        />
      </div>
      <PhotoField
        personName={fields.name || editing?.name || ""}
        hasSaved={editing?.has_photo ?? false}
        loadSaved={editing ? loadPhoto : null}
        choice={photo}
        onChange={setPhoto}
        supportingText="Kept with the judge's details."
      />
      <ErrorNotice
        error={mutation.error}
        title={editing ? "Couldn't save the judge" : "Couldn't add the judge"}
      />
      <div className="flex justify-end gap-2">
        {editing ? (
          <Button type="button" variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button
          type="submit"
          icon={editing ? "check" : "add"}
          isLoading={mutation.isPending || savePhoto.isPending}
        >
          {editing ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  );
}
