import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { usePreferences } from "@/features/preferences/hooks";
import {
  RetrievalSettingsForm,
  RetrievalSummary,
} from "@/features/preferences/components/RetrievalSettingsForm";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useMeta } from "@/shared/hooks/useMeta";
import type { RetrievalSettings } from "../types";

/** Sliders are saved once they stop moving. */
const SAVE_DELAY_MS = 600;

const isSame = (a: RetrievalSettings, b: RetrievalSettings) =>
  a.material_mode === b.material_mode &&
  a.chunk_count === b.chunk_count &&
  a.search_type === b.search_type &&
  a.mmr_variety === b.mmr_variety &&
  (a.rerank_model_id ?? null) === (b.rerank_model_id ?? null) &&
  a.max_output_tokens === b.max_output_tokens &&
  a.document_source === b.document_source;

/**
 * Your Retrieval settings in a hearing: the same settings as Ask AI (remembered in this
 * browser), saved on the hearing for you alone, so the AI answers your questions with them.
 * Each judge and advocate has their own; usage is charged to the Lead Judge.
 * `save` sends them (the Lead Judge's Court Room or the hearing page); `onSaved` keeps the
 * page's copy of what is saved up to date.
 */
export function HearingRetrievalSettings({
  saved,
  save: send,
  onSaved,
}: {
  saved: RetrievalSettings;
  save: (settings: RetrievalSettings) => Promise<RetrievalSettings>;
  onSaved: (result: RetrievalSettings) => void;
}) {
  const meta = useMeta();
  const { materialMode, chunkCount, searchType, mmrVariety, rerankModelId, maxOutputTokens } =
    usePreferences();
  const chosen = useMemo<RetrievalSettings>(
    () => ({
      material_mode: materialMode,
      chunk_count: chunkCount,
      search_type: searchType,
      mmr_variety: mmrVariety,
      rerank_model_id: rerankModelId,
      max_output_tokens: maxOutputTokens,
      document_source: "cleaned", // the Court Room searches: whole documents aren't offered there
    }),
    [materialMode, chunkCount, searchType, mmrVariety, rerankModelId, maxOutputTokens],
  );
  const settled = useDebouncedValue(chosen, SAVE_DELAY_MS);
  const save = useMutation({
    mutationFn: send,
    onSuccess: onSaved,
  });
  const { mutate, isPending } = save;
  const isReady = Boolean(meta.data); // the preferences are in the server's ranges only once it has answered
  const isSaved = isSame(chosen, saved);

  useEffect(() => {
    if (isReady && !isPending && !isSame(settled, saved)) mutate(settled);
  }, [isReady, isPending, settled, saved, mutate]);

  return (
    <section aria-label="Retrieval settings" className="flex flex-col gap-1">
      <ExpansionPanel summary={<RetrievalSummary />} icon="tune">
        <RetrievalSettingsForm isWholeDocumentsOffered={false} />
      </ExpansionPanel>
      <p className="text-body-small text-on-surface-variant" aria-live="polite">
        {isSaved
          ? "The AI answers your questions in this hearing with these settings (same as Ask AI). Everyone has their own."
          : "Saving for you in this hearing…"}
      </p>
      <ErrorNotice error={save.error} title="Couldn't save the settings for this hearing" />
    </section>
  );
}
