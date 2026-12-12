import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { SelectField } from "@/shared/components/SelectField";
import { Slider } from "@/shared/components/Slider";
import { useMeta } from "@/shared/hooks/useMeta";
import type { Meta } from "@/shared/api/types";
import { usePreferences } from "../hooks";
import type { DocumentSource, MaterialMode, SearchType } from "../preferencesContext";

type ModelOption = Meta["rerank_models"][number];

const NO_RERANKING = "";

// Hosted rerankers (the API's config.RERANK_ONLY_PROVIDERS); other Rank models are LLMs that grade passages.
const HOSTED_RERANK_PROVIDERS = ["cohere"];

const MATERIAL_HELP: Record<MaterialMode, string> = {
  auto: "Sends everything when the chosen folders hold at most 25,000 characters; otherwise searches for the relevant parts with the settings below.",
  search:
    "Searches by meaning and sends only the best-matching chunks (settings below). Keeps costs down on long material; the search can miss a passage the answer needed.",
  summaries:
    "Searches only the documents' saved summaries (Summarize → Save on a document) and sends the best-matching chunks. Good for broad questions across many documents; documents without a saved summary aren't searched, and details left out of a summary can't be found.",
  documents:
    "No search: every document of the one chosen folder is sent whole, in groups of up to 100,000 characters. The model reads group after group and revises its answer each time, so it sees everything — best for broad questions such as the chances of the petition. Slower and costlier: each group is a model call (a 3,500,000-character folder is 35 calls), and each may write as much as the model allows. Repeat questions are cheaper where the provider caches the documents.",
};

const DOCUMENT_SOURCE_HELP: Record<DocumentSource, string> = {
  cleaned:
    "Each document's cleaned text, or the original's if no page needed cleaning. PDFs not cleaned yet are left out (the answer names them).",
  summaries:
    "Each document's saved summary: far shorter, so fewer groups and lower cost, but only what the summaries kept. Documents without a saved summary are left out.",
};

const MATERIAL_SHORT: Record<MaterialMode, string> = {
  auto: "Automatic",
  search: "Always search",
  summaries: "Search summaries",
  documents: "Whole documents",
};

const SEARCH_HELP: Record<SearchType, string> = {
  similarity:
    "The chunks closest to the question. Best for a specific point; near-repeats can crowd out other documents.",
  mmr: "MMR: chunks close to the question but unlike each other, from a wider search. Best for broad questions that need many documents. No extra cost.",
};

/** What the chosen ranking does, shown under "Rank passages with". */
function describeRanking(model: ModelOption | undefined): string {
  if (!model) return "Uses the search order as-is. Fastest, no extra cost.";
  if (HOSTED_RERANK_PROVIDERS.includes(model.provider))
    return `${model.label} reads the question with each passage and puts the most relevant first. A small extra cost per question.`;
  return `${model.label} grades every passage found and keeps the best. Slower, and it uses tokens.`;
}

/** "Retrieval settings  Automatic · 8 chunks · MMR, variety 50% · No re-ranking · 2,048 tokens": the header of the collapsed
 * panel. Analyze Judgement leaves out the chunks, which it doesn't use. */
export function RetrievalSummary({ hasChunkCount = true }: { hasChunkCount?: boolean }) {
  const meta = useMeta();
  const {
    materialMode,
    documentSource,
    chunkCount,
    searchType,
    mmrVariety,
    rerankModelId,
    maxOutputTokens,
    analysisMaxOutputTokens,
  } = usePreferences();
  const ranker =
    meta.data?.rerank_models.find((model) => model.id === rerankModelId)?.label ?? "No re-ranking";
  if (hasChunkCount && materialMode === "documents") {
    return (
      <span className="flex flex-wrap items-baseline gap-x-3">
        Retrieval settings
        <span className="text-body-small text-on-surface-variant">
          Whole documents · {documentSource === "summaries" ? "saved summaries" : "cleaned"} · groups of
          100,000 characters · the model&apos;s output limit
        </span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      Retrieval settings
      <span className="text-body-small text-on-surface-variant">
        {hasChunkCount ? `${MATERIAL_SHORT[materialMode]} · ` : ""}
        {hasChunkCount
          ? `${chunkCount} chunks · ${searchType === "mmr" ? `MMR, variety ${mmrVariety}%` : "Similarity"} · `
          : ""}
        {`${ranker} · `}
        {(hasChunkCount ? maxOutputTokens : analysisMaxOutputTokens).toLocaleString("en-IN")} tokens
      </span>
    </span>
  );
}

type RetrievalSettingsFormProps = {
  /** Analyze Judgement sends a fixed number of passages, so it hides this slider; it also has
   * its own Max Token, kept apart from Ask AI's. */
  hasChunkCount?: boolean;
  /** The Court Room searches only: it doesn't offer sending whole documents. */
  isWholeDocumentsOffered?: boolean;
};

/**
 * Retrieval settings, shown on Ask AI (under the folder picker) and Analyze Judgement:
 * how many passages go with a question, how they are ranked (Rank models from Master ->
 * Add Model) and the longest answer. Side by side on wide screens; one setting for both
 * pages, remembered in this browser.
 */
export function RetrievalSettingsForm({
  hasChunkCount = true,
  isWholeDocumentsOffered = true,
}: RetrievalSettingsFormProps) {
  const meta = useMeta();
  const {
    materialMode,
    setMaterialMode,
    documentSource,
    setDocumentSource,
    chunkCount,
    setChunkCount,
    searchType,
    setSearchType,
    mmrVariety,
    setMmrVariety,
    rerankModelId,
    setRerankModelId,
    maxOutputTokens: askMaxOutputTokens,
    setMaxOutputTokens: setAskMaxOutputTokens,
    analysisMaxOutputTokens,
    setAnalysisMaxOutputTokens,
  } = usePreferences();
  // Ask AI and Analyze Judgement each keep their own Max Token.
  const maxOutputTokens = hasChunkCount ? askMaxOutputTokens : analysisMaxOutputTokens;
  const setMaxOutputTokens = hasChunkCount ? setAskMaxOutputTokens : setAnalysisMaxOutputTokens;
  const chunkRange = meta.data?.chunk_count ?? { min: 4, max: 200, default: 8 };
  const varietyRange = meta.data?.mmr_variety ?? { min: 0, max: 100, default: 50 };
  const tokenRange = meta.data?.max_output_tokens ?? { min: 1000, max: 20000, default: 2048 };
  const rankModels = meta.data?.rerank_models ?? [];
  const unavailable = rankModels.filter((model) => !model.is_available);
  const chosen = rankModels.find((model) => model.id === rerankModelId);
  const isWhole = hasChunkCount && materialMode === "documents";

  return (
    <div
      className={cn(
        "grid items-start gap-4 medium:grid-cols-2",
        hasChunkCount ? "expanded:grid-cols-3" : "expanded:grid-cols-2",
      )}
    >
      {hasChunkCount ? (
        <div className="col-span-full max-w-2xl">
          <SelectField
            label="Material sent with each question"
            value={materialMode}
            onChange={(event) => setMaterialMode(event.target.value as MaterialMode)}
            supportingText={MATERIAL_HELP[materialMode]}
          >
            <option value="auto">Automatic (recommended)</option>
            <option value="search">Always search for the relevant parts</option>
            <option value="summaries">Always search for the relevant parts from Summary</option>
            {isWholeDocumentsOffered || materialMode === "documents" ? (
              <option value="documents">Send whole documents, no search (one folder, in groups)</option>
            ) : null}
          </SelectField>
        </div>
      ) : null}
      {isWhole ? (
        <div className="col-span-full max-w-2xl">
          <SelectField
            label="Send"
            value={documentSource}
            onChange={(event) => setDocumentSource(event.target.value as DocumentSource)}
            supportingText={DOCUMENT_SOURCE_HELP[documentSource]}
          >
            <option value="cleaned">Cleaned documents</option>
            <option value="summaries">Saved summaries</option>
          </SelectField>
        </div>
      ) : null}
      {hasChunkCount && !isWhole ? (
        <Slider
          label="Chunks pulled per Query"
          value={chunkCount}
          min={chunkRange.min}
          max={chunkRange.max}
          onChange={setChunkCount}
          help="How many chunks go with the question, in total across all selected folders (not per folder). More chunks, more tokens used."
        />
      ) : null}
      {hasChunkCount && !isWhole ? (
        <SelectField
          label="Search"
          value={searchType}
          onChange={(event) => setSearchType(event.target.value as SearchType)}
          supportingText={SEARCH_HELP[searchType]}
        >
          <option value="similarity">Similarity (closest chunks)</option>
          <option value="mmr">MMR (relevant and varied)</option>
        </SelectField>
      ) : null}
      {hasChunkCount && !isWhole && searchType === "mmr" ? (
        <Slider
          label="Variety"
          value={mmrVariety}
          min={varietyRange.min}
          max={varietyRange.max}
          step={5}
          onChange={setMmrVariety}
          help="0: as relevant as possible (same as Similarity). 100: as different from each other as possible. 50 (LangChain's lambda_mult 0.5) suits most questions; 60–70 for very broad ones."
        />
      ) : null}
      {isWhole ? null : (
        <>
          <SelectField
            label="Rank passages with"
            value={rerankModelId ?? NO_RERANKING}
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
            <option value={NO_RERANKING}>No re-ranking</option>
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
        </>
      )}
    </div>
  );
}
