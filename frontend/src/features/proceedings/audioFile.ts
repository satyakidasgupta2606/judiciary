/** Audio files the server transcribes (backend config.ALLOWED_AUDIO_TYPES), by type or extension:
 *  Windows often gives an .m4a no type, or "audio/x-m4a". */
const TYPES_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  opus: "audio/ogg",
};
const ALLOWED_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
]);

/** For the file picker. */
export const AUDIO_FILE_ACCEPT = [
  ...Object.keys(TYPES_BY_EXTENSION).map((extension) => `.${extension}`),
  ...ALLOWED_TYPES,
].join(",");
export const AUDIO_FILE_KINDS = "MP3, M4A, WAV, WebM or OGG";

/** The content type to send the file as, or null when the server won't take it. */
export function getAudioType(file: File): string | null {
  const type = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (ALLOWED_TYPES.has(type)) return type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPES_BY_EXTENSION[extension] ?? null;
}
