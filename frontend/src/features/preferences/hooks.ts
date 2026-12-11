import { useContext } from "react";
import { PreferencesContext } from "./preferencesContext";

export function usePreferences() {
  return useContext(PreferencesContext);
}

/** Chunking settings (Documents) as the API takes them: sent with every upload and Embed. */
export function useChunking() {
  const { chunkSizeChars, chunkOverlapChars, readModelId } = useContext(PreferencesContext);
  return {
    chunk_size_chars: chunkSizeChars,
    chunk_overlap_chars: chunkOverlapChars,
    ...(readModelId ? { read_model_id: readModelId } : {}),
  };
}
