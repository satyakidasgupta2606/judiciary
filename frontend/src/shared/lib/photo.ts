/** The same limits the server checks (Master -> Advocates and Judges -> Photo). */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** What Save does with the photo: leave it, put in a new one, or take it away. */
export type PhotoChoice = { kind: "keep" } | { kind: "new"; file: File } | { kind: "remove" };

export const KEEP_PHOTO: PhotoChoice = { kind: "keep" };

/** Why this file can't be the photo (checked again by the server), or null. */
export function checkPhotoFile(file: File): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return "Choose a JPEG, PNG or WebP image.";
  if (file.size > PHOTO_MAX_BYTES) return "The photo must be at most 2 MB.";
  return null;
}
