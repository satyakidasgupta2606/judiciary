import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { usePreferences } from "@/features/preferences/hooks";
import {
  RetrievalSettingsForm,
  RetrievalSummary,
} from "@/features/preferences/components/RetrievalSettingsForm";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SelectField } from "@/shared/components/SelectField";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useMeta } from "@/shared/hooks/useMeta";
import type { RetrievalSettings } from "../types";
import { MODEL_DEFAULT_LABEL, useAiModel } from "../useAiModel";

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
  isOpen,
  onClose,
}: {
  saved: RetrievalSettings;
  save: (settings: RetrievalSettings) => Promise<RetrievalSettings>;
  onSaved: (result: RetrievalSettings) => void;
  /** The Settings pop-up (opened by the Settings button beside Case Details). It stays mounted
   *  while closed, so a change made elsewhere is still saved for this hearing. */
  isOpen: boolean;
  onClose: () => void;
}) {
  const meta = useMeta();
  const aiModel = useAiModel();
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
  // The preferences are in the server's ranges only once it has answered (before that they are 0).
  const isReady = Boolean(meta.data) && chosen.chunk_count > 0 && chosen.max_output_tokens > 0;
  const isSaved = isSame(chosen, saved);
  const lastSent = useRef<RetrievalSettings | null>(null);

  useEffect(() => {
    // Only once the choice has settled (not a stale value from before it loaded), and each choice
    // once: a refused one isn't sent again until it changes.
    if (!isReady || isPending || !isSame(settled, chosen) || isSame(settled, saved)) return;
    if (lastSent.current && isSame(lastSent.current, settled)) return;
    lastSent.current = settled;
    mutate(settled);
  }, [isReady, isPending, settled, chosen, saved, mutate]);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Settings"
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2">
          <RetrievalSummary />
          {aiModel.modelLabel ? (
            <span className="text-label-medium text-on-surface-variant">
              · {aiModel.modelLabel} · thinking {aiModel.thinking.label}
            </span>
          ) : null}
        </span>
      }
      variant="wide"
      actions={
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      }
    >
      <section aria-label="Retrieval settings" className="flex flex-col gap-4">
        <div className="flex flex-col gap-4">
          {/* The model and thinking of every AI action here: arguing, the AI judge, answers, reviews. */}
          <div className="grid gap-4 medium:grid-cols-2">
            <SelectField
              label="AI model"
              value={aiModel.modelId}
              disabled={!aiModel.models.length}
              onChange={(event) => aiModel.choose(event.target.value)}
              supportingText="Argues, asks, answers, reviews and drafts for you in this hearing."
            >
              {aiModel.models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Thinking"
              value={aiModel.thinking.value}
              disabled={!aiModel.thinking.hasLevels}
              onChange={(event) => aiModel.thinking.choose(event.target.value)}
              supportingText={
                aiModel.thinking.hasLevels
                  ? "More thinking is slower and uses part of Max Token. Default: the model decides."
                  : `${aiModel.modelLabel || "This model"} doesn't think before answering.`
              }
            >
              <option value="">{MODEL_DEFAULT_LABEL}</option>
              {aiModel.thinking.levels.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </SelectField>
          </div>
          <RetrievalSettingsForm isWholeDocumentsOffered={false} />
        </div>
        <p className="text-body-small text-on-surface-variant" aria-live="polite">
          {isSaved
            ? "The AI answers your questions in this hearing with these settings (same as Ask AI). Everyone has their own."
            : "Saving for you in this hearing…"}
        </p>
        <ErrorNotice error={save.error} title="Couldn't save the settings for this hearing" />
      </section>
    </Dialog>
  );
}
