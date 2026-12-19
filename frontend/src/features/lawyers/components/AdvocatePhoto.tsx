import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { lawyersApi } from "../api";
import { useLawyerPhoto } from "../hooks";
import type { Lawyer } from "../types";

const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

/** Master -> Advocates -> Photo: shown, gently animated and marked AI, while the AI advocate
 *  speaks for them in a hearing (never as a video of them). Saved at once. */
export function AdvocatePhoto({ advocate }: { advocate: Lawyer }) {
  const photo = useLawyerPhoto(advocate.id);
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const version = photo.data ? JSON.stringify(photo.data) : "";
  const hasPhoto = photo.data ? photo.data.has_photo : advocate.has_photo;
  useEffect(() => {
    if (!hasPhoto) {
      setUrl(null);
      return;
    }
    const controller = new AbortController();
    let made: string | null = null;
    void lawyersApi
      .photo(advocate.id, controller.signal)
      .then(({ blob }) => {
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [advocate.id, hasPhoto, version]);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-label-large text-on-surface">Photo</span>
      <div className="flex flex-wrap items-center gap-3">
        {url ? (
          <img src={url} alt={`${advocate.name}'s photo`} className="size-16 rounded-full object-cover" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-full bg-surface-container-highest text-on-surface-variant">
            <Icon name="person" className="size-8" />
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept={PHOTO_TYPES}
          aria-label={`Photo of ${advocate.name}`}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) photo.mutate(file);
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="tonal"
          icon="cloudUpload"
          isLoading={photo.isPending}
          onClick={() => input.current?.click()}
        >
          {hasPhoto ? "Change photo" : "Upload photo"}
        </Button>
        {hasPhoto ? (
          <Button type="button" variant="text" icon="delete" onClick={() => photo.mutate(null)}>
            Remove
          </Button>
        ) : null}
      </div>
      <p className="text-body-small text-on-surface-variant">
        JPEG, PNG or WebP, up to 2 MB. Shown, gently animated and marked AI, while the AI advocate speaks for{" "}
        {advocate.name} in a hearing; it is never made into a video of them. Use only a photo they have agreed
        to.
      </p>
      <ErrorNotice error={photo.error} title="Couldn't save the photo" />
    </div>
  );
}
