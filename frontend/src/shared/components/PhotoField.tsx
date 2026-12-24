import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/Button";
import { Icon } from "@/shared/components/Icon";
import { PhotoCropper } from "@/shared/components/PhotoCropper";
import { checkPhotoFile, KEEP_PHOTO, PHOTO_TYPES, type PhotoChoice } from "@/shared/lib/photo";

type PhotoFieldProps = {
  /** Whose photo: in the labels ("Photo of …"). */
  personName: string;
  /** A photo is saved already (editing). */
  hasSaved: boolean;
  /** Fetches the saved photo (it needs the sign-in); null when adding. */
  loadSaved: ((signal: AbortSignal) => Promise<Blob>) | null;
  choice: PhotoChoice;
  onChange: (choice: PhotoChoice) => void;
  /** One line under the field: what the photo is for. */
  supportingText: string;
};

/**
 * An optional photo in a Master form: pick, change or remove it; it is saved with the form's
 * Save (or Add).
 */
export function PhotoField({
  personName,
  hasSaved,
  loadSaved,
  choice,
  onChange,
  supportingText,
}: PhotoFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [pickedUrl, setPickedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Adjusting: the photo in the cropper (a newly chosen file, or the saved photo).
  const [adjusting, setAdjusting] = useState<Blob | null>(null);
  const [original, setOriginal] = useState<File | null>(null); // the chosen file, before adjusting
  const who = personName.trim() || "this person";

  useEffect(() => {
    if (!hasSaved || !loadSaved) {
      setSavedUrl(null);
      return;
    }
    const controller = new AbortController();
    let made: string | null = null;
    loadSaved(controller.signal)
      .then((blob) => {
        made = URL.createObjectURL(blob);
        setSavedUrl(made);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [hasSaved, loadSaved]);

  const pickedFile = choice.kind === "new" ? choice.file : null;
  useEffect(() => {
    if (!pickedFile) {
      setPickedUrl(null);
      return;
    }
    const made = URL.createObjectURL(pickedFile);
    setPickedUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [pickedFile]);

  const shown = choice.kind === "new" ? pickedUrl : choice.kind === "remove" ? null : savedUrl;
  const hasPhoto = choice.kind === "new" || (choice.kind === "keep" && hasSaved);

  return (
    <div className="flex flex-col gap-2">
      <span className="text-label-large text-on-surface">Photo (optional)</span>
      <div className="flex flex-wrap items-center gap-3">
        {shown ? (
          <img src={shown} alt={`Photo of ${who}`} className="size-16 rounded-full object-cover" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-full bg-surface-container-highest text-on-surface-variant">
            <Icon name="person" className="size-8" />
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept={PHOTO_TYPES.join(",")}
          aria-label={`Choose a photo of ${who}`}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const problem = checkPhotoFile(file);
            setError(problem);
            if (problem) return;
            setOriginal(file);
            setAdjusting(file); // adjust it within the circle before it is used
          }}
        />
        <Button type="button" variant="tonal" icon="cloudUpload" onClick={() => input.current?.click()}>
          {hasPhoto ? "Change photo" : "Upload photo"}
        </Button>
        {hasPhoto ? (
          <Button
            type="button"
            variant="text"
            icon="crop"
            onClick={() => {
              if (choice.kind === "new") setAdjusting(original ?? choice.file);
              else if (loadSaved)
                void loadSaved(new AbortController().signal)
                  .then(setAdjusting)
                  .catch(() => setError("Couldn't open the saved photo to adjust it."));
            }}
          >
            Adjust
          </Button>
        ) : null}
        {hasPhoto ? (
          <Button
            type="button"
            variant="text"
            icon="delete"
            onClick={() => {
              setError(null);
              onChange(hasSaved ? { kind: "remove" } : KEEP_PHOTO);
            }}
          >
            Remove
          </Button>
        ) : null}
        {choice.kind === "remove" ? (
          <Button type="button" variant="text" icon="undo" onClick={() => onChange(KEEP_PHOTO)}>
            Keep the photo
          </Button>
        ) : null}
      </div>
      <p className="text-body-small text-on-surface-variant">
        JPEG, PNG or WebP, up to 2 MB. {supportingText}
        {choice.kind === "keep" ? "" : " Saved with the rest of the form."}
      </p>
      {error ? (
        <p role="alert" className="text-body-small text-error">
          {error}
        </p>
      ) : null}
      {adjusting ? (
        <PhotoCropper
          source={adjusting}
          personName={who}
          onUse={(file) => {
            setAdjusting(null);
            onChange({ kind: "new", file });
          }}
          onCancel={() => setAdjusting(null)}
        />
      ) : null}
    </div>
  );
}
