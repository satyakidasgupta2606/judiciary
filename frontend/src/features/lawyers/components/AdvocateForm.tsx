import { useCallback, useState, type SyntheticEvent } from "react";
import { useStates } from "@/features/states/hooks";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SelectField } from "@/shared/components/SelectField";
import { TextArea } from "@/shared/components/TextArea";
import { TextField } from "@/shared/components/TextField";
import { useMeta } from "@/shared/hooks/useMeta";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { PhotoField } from "@/shared/components/PhotoField";
import { KEEP_PHOTO, type PhotoChoice } from "@/shared/lib/photo";
import { lawyersApi } from "../api";
import { useAddLawyer, useSaveLawyerPhoto, useUpdateLawyer } from "../hooks";
import type { Lawyer, LawyerCreate } from "../types";
import { ADVOCATE_LIMITS, checkAdvocate, type AdvocateFieldErrors } from "../validation";

const EMPTY: LawyerCreate = {
  name: "",
  aor_code: "",
  mobile: "",
  email: "",
  address: "",
  state: "",
  pin: "",
  voice: "",
};

function toFields(advocate: Lawyer | null): LawyerCreate {
  if (!advocate) return EMPTY;
  const { name, aor_code, mobile, email, address, state, pin, voice } = advocate;
  return { name, aor_code, mobile, email, address, state, pin, voice };
}

type AdvocateFormProps = {
  /** The advocate being edited, or null to add a new one. */
  editing: Lawyer | null;
  onDone: () => void;
};

/** Add or edit an advocate: Name (required), AOR Code, Mobile No, Email, Address, State, Pin. */
export function AdvocateForm({ editing, onDone }: AdvocateFormProps) {
  const states = useStates();
  const voices = useMeta().data?.live_voices ?? [];
  const addLawyer = useAddLawyer();
  const updateLawyer = useUpdateLawyer();
  const mutation = editing ? updateLawyer : addLawyer;
  const showSnackbar = useSnackbar();
  const [fields, setFields] = useState<LawyerCreate>(() => toFields(editing));
  const [errors, setErrors] = useState<AdvocateFieldErrors>({});
  const [photo, setPhoto] = useState<PhotoChoice>(KEEP_PHOTO);
  const savePhoto = useSaveLawyerPhoto();
  const editingId = editing?.id ?? null;
  const loadPhoto = useCallback(
    (signal: AbortSignal) =>
      editingId
        ? lawyersApi.photo(editingId, signal).then(({ blob }) => blob)
        : Promise.reject(new Error("none")),
    [editingId],
  );
  const set = (key: keyof LawyerCreate) => (value: string) =>
    setFields((current) => ({ ...current, [key]: value }));

  // A state since removed from Master -> States stays selectable for the advocate who has it.
  const stateNames = (states.data ?? []).map((state) => state.name);
  if (fields.state && !stateNames.includes(fields.state)) stateNames.push(fields.state);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: LawyerCreate = {
      name: fields.name.trim(),
      aor_code: fields.aor_code.trim(),
      mobile: fields.mobile.replace(/[\s-]/g, ""), // "98765 43210" -> "9876543210"
      email: fields.email.trim(),
      address: fields.address.trim(),
      state: fields.state,
      pin: fields.pin.trim(),
      voice: fields.voice,
    };
    const found = checkAdvocate({
      name: body.name,
      mobile: body.mobile,
      email: body.email,
      pin: body.pin,
    });
    setErrors(found);
    if (Object.keys(found).length) return;
    const done = (saved: Lawyer, photoNote = "") => {
      showSnackbar(`${saved.name} ${editing ? "saved" : "added"}${photoNote}`);
      setFields(EMPTY);
      setPhoto(KEEP_PHOTO);
      onDone();
    };
    // The photo goes up once the advocate is saved (a new one needs its id first).
    const finish = (saved: Lawyer) => {
      if (photo.kind === "keep") return done(saved);
      savePhoto.mutate(
        { id: saved.id, choice: photo },
        {
          onSuccess: () => done(saved),
          onError: (error) => done(saved, `, but the photo couldn't be saved: ${error.message}`),
        },
      );
    };
    if (editing) updateLawyer.mutate({ id: editing.id, body }, { onSuccess: finish });
    else addLawyer.mutate(body, { onSuccess: finish });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate>
      <h3 className="text-title-small">{editing ? `Edit ${editing.name}` : "Add an advocate"}</h3>
      <div className="grid gap-3 medium:grid-cols-2">
        <TextField
          label="Name"
          value={fields.name}
          maxLength={ADVOCATE_LIMITS.nameMaxChars}
          onChange={(event) => set("name")(event.target.value)}
          error={errors.name}
          supportingText="As it should appear on cases, e.g. Kapil Sibal, Sr. Adv."
          required
        />
        <TextField
          label="AOR Code"
          value={fields.aor_code}
          maxLength={ADVOCATE_LIMITS.aorCodeMaxChars}
          onChange={(event) => set("aor_code")(event.target.value)}
          supportingText="Advocate-on-Record code, if any."
        />
        <TextField
          label="Mobile No"
          type="tel"
          inputMode="tel"
          value={fields.mobile}
          maxLength={16}
          onChange={(event) => set("mobile")(event.target.value)}
          error={errors.mobile}
        />
        <TextField
          label="Email"
          type="email"
          value={fields.email}
          maxLength={ADVOCATE_LIMITS.emailMaxChars}
          onChange={(event) => set("email")(event.target.value)}
          error={errors.email}
        />
        <TextArea
          label="Address"
          className="medium:col-span-2"
          rows={2}
          value={fields.address}
          maxLength={ADVOCATE_LIMITS.addressMaxChars}
          onChange={(event) => set("address")(event.target.value)}
        />
        <SelectField
          label="State"
          value={fields.state}
          onChange={(event) => set("state")(event.target.value)}
          supportingText="From Master → States."
        >
          <option value="">Choose a state…</option>
          {stateNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Pin"
          inputMode="numeric"
          value={fields.pin}
          maxLength={6}
          onChange={(event) => set("pin")(event.target.value)}
          error={errors.pin}
        />
        <SelectField
          label="AI voice"
          value={fields.voice}
          onChange={(event) => set("voice")(event.target.value)}
          supportingText="The Gemini Live voice the AI speaks in when it argues or answers for this advocate in a hearing."
        >
          <option value="">Default voice</option>
          {voices.map((voice) => (
            <option key={voice.name} value={voice.name}>
              {voice.name} — {voice.character}
            </option>
          ))}
        </SelectField>
      </div>
      <PhotoField
        personName={fields.name || editing?.name || ""}
        hasSaved={editing?.has_photo ?? false}
        loadSaved={editing ? loadPhoto : null}
        choice={photo}
        onChange={setPhoto}
        supportingText="Shown, gently animated and marked AI, while the AI advocate speaks for them in a hearing; never made into a video of them. Use only a photo they have agreed to."
      />
      <ErrorNotice
        error={mutation.error}
        title={editing ? "Couldn't save the advocate" : "Couldn't add the advocate"}
      />
      <div className="flex justify-end gap-2">
        {editing ? (
          <Button type="button" variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button
          type="submit"
          icon={editing ? "check" : "personAdd"}
          isLoading={mutation.isPending || savePhoto.isPending}
        >
          {editing ? "Save" : "Add"}
        </Button>
      </div>
    </form>
  );
}
