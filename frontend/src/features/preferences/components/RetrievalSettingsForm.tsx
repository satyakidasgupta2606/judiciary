import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { SelectField } from "@/shared/components/SelectField";
import { Slider } from "@/shared/components/Slider";
import { useMeta } from "@/shared/hooks/useMeta";
import type { Meta } from "@/shared/api/types";
import { usePreferences } from "../hooks";

type ModelOption = Meta["rerank_models"][number];

const SIMILARITY_ONLY = "";

// Hosted rerankers (the API's config.RERANK_ONLY_PROVIDERS); other Rank models are LLMs that grade passages.
const HOSTED_RERANK_PROVIDERS = ["cohere"];

/** What the chosen ranking does, shown under "Rank passages with". */
function describeRanking(model: ModelOption | undefined): string {
  if (!model) return "Uses the search order as-is. Fastest, no extra cost.";
  if (HOSTED_RERANK_PROVIDERS.includes(model.provider))
    return `${model.label} reads the question with each passage and puts the most relevant first. A small extra cost per question.`;
  return `${model.label} grades every passage found and keeps the best. Slower, and it uses tokens.`;
}

/** "Retrieval settings  8 chunks · Similarity only · 2,048 tokens": the header of the collapsed
 * panel. Analyze Judgement leaves out the chunks, which it doesn't use. */
export function RetrievalSummary({ hasChunkCount = true }: { hasChunkCount?: boolean }) {
  const meta = useMeta();
  const { chunkCount, rerankModelId, maxOutputTokens } = usePreferences();
  const ranker =
    meta.data?.rerank_models.find((model) => model.id === rerankModelId)?.label ?? "Similarity only";
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      Retrieval settings
      <span className="text-body-small text-on-surface-variant">
        {hasChunkCount ? `${chunkCount} chunks · ` : ""}
        {ranker} · {maxOutputTokens.toLocaleString("en-IN")} tokens
      </span>
    </span>
  );
}

type RetrievalSettingsFormProps = {
  /** Analyze Judgement sends a fixed number of passages, so it hides this slider. */
  hasChunkCount?: boolean;
};

/**
 * Retrieval settings, shown on Ask AI (under the folder picker) and Analyze Judgement:
 * how many passages go with a question, how they are ranked (Rank models from Master ->
 * Add Model) and the longest answer. Side by side on wide screens; one setting for both
 * pages, remembered in this browser.
 */
export function RetrievalSettingsForm({ hasChunkCount = true }: RetrievalSettingsFormProps) {
  const meta = useMeta();
  const { chunkCount, setChunkCount, rerankModelId, setRerankModelId, maxOutputTokens, setMaxOutputTokens } =
    usePreferences();
  const chunkRange = meta.data?.chunk_count ?? { min: 4, max: 200, default: 8 };
  const tokenRange = meta.data?.max_output_tokens ?? { min: 1000, max: 20000, default: 2048 };
  const rankModels = meta.data?.rerank_models ?? [];
  const unavailable = rankModels.filter((model) => !model.is_available);
  const chosen = rankModels.find((model) => model.id === rerankModelId);

  return (
    <div
      className={cn(
        "grid items-start gap-4 medium:grid-cols-2",
        hasChunkCount ? "expanded:grid-cols-3" : "expanded:grid-cols-2",
      )}
    >
      {hasChunkCount ? (
        <Slider
          label="Chunks pulled per Query"
          value={chunkCount}
          min={chunkRange.min}
          max={chunkRange.max}
          onChange={setChunkCount}
          help="How many candidate chunks to retrieve from EACH selected category's own index. Higher number of chunks, more token used"
        />
      ) : null}
      <SelectField
        label="Rank passages with"
        value={rerankModelId ?? SIMILARITY_ONLY}
        disabled={!meta.data}
        onChange={(event) => setRerankModelId(event.target.value || null)}
        supportingText={
          <span className="flex flex-col gap-1">
            {unavailable.map((model) => (
              <span key={model.id} className="flex items-start gap-1 text-warning">
                <Icon name="warning" className="mt-0.5 size-4 shrink-0" />
                {model.label}: {model.missing_setting ?? "its API key"} is not set on the server
              </span>
            ))}
            <span>{describeRanking(chosen)}</span>
          </span>
        }
      >
        <option value={SIMILARITY_ONLY}>Similarity only (no re-ranking)</option>
        {rankModels.map((model) => (
          <option key={model.id} value={model.id} disabled={!model.is_available}>
            {model.label}
            {model.is_available ? "" : " — unavailable"}
          </option>
        ))}
      </SelectField>
      <Slider
        label="Max Token"
        value={maxOutputTokens}
        min={tokenRange.min}
        max={tokenRange.max}
        step={1}
        onChange={setMaxOutputTokens}
        help="For bigger output increase Max Token. However it will consume more token"
      />
    </div>
  );
}
