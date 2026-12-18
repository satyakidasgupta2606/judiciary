import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { SelectField } from "@/shared/components/SelectField";
import { Slider } from "@/shared/components/Slider";
import { useMeta } from "@/shared/hooks/useMeta";
import { usePreferences } from "../hooks";

// Used only until the server's limits arrive (GET /meta).
const DEFAULT_SIZE_RANGE = { min: 50, max: 6000 };
const DEFAULT_OVERLAP_RANGE = { min: 0, max: 2000 };

/** "Chunking settings  2,000 characters · 350 overlap · Read pages: Gemini 3.5 Flash Lite": the collapsed panel's header. */
function ChunkingSummary() {
  const meta = useMeta();
  const { chunkSizeChars, chunkOverlapChars, readModelId } = usePreferences();
  const reader = meta.data?.read_pages_models.find((model) => model.id === readModelId)?.label;
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      Chunking settings
      <span className="text-body-small text-on-surface-variant">
        {chunkSizeChars.toLocaleString("en-IN")} characters · {chunkOverlapChars.toLocaleString("en-IN")}{" "}
        overlap{reader ? ` · Read pages: ${reader}` : ""}
      </span>
    </span>
  );
}

/** How documents are cleaned and split before embedding: the Read Pages model, chunk size and overlap. */
export function ChunkingSettingsForm() {
  const meta = useMeta();
  const {
    chunkSizeChars,
    setChunkSizeChars,
    chunkOverlapChars,
    setChunkOverlapChars,
    readModelId,
    setReadModelId,
    modelLabel,
    thinkingLevels,
    summaryThinkingLevel,
    setSummaryThinkingLevel,
  } = usePreferences();
  const readModels = (meta.data?.read_pages_models ?? []).filter((model) => model.is_available);
  const sizeRange = meta.data?.chunk_size_chars ?? DEFAULT_SIZE_RANGE;
  const overlapRange = meta.data?.chunk_overlap_chars ?? DEFAULT_OVERLAP_RANGE;
  // The slider always shows the full 0-2,000 range; the overlap must stay below the chunk
  // size, so a value past that stops just under it (the overlap's "?" says so).
  const overlapCap = chunkSizeChars - 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 medium:grid-cols-2">
        <Slider
          label="Chunk Size (characters)"
          value={chunkSizeChars}
          min={sizeRange.min}
          max={sizeRange.max}
          onChange={setChunkSizeChars}
          help="Smaller chunks (closer to one verse/paragraph) tend to give sharper, more focused retrieval — but produce many more chunks to embed, taking longer and using more of your embedding quota."
        />
        <Slider
          label="Chunk Overlap (characters)"
          value={chunkOverlapChars}
          min={overlapRange.min}
          max={overlapRange.max}
          onChange={(chars) => setChunkOverlapChars(Math.min(chars, overlapCap))}
          help="Characters repeated between neighbouring chunks, so a sentence split at a boundary still appears whole in one of them. It must be less than the chunk size; the slider stops just below it."
          warning="Set it to 1/6th of chunk size"
        />
      </div>
      <div className="grid items-start gap-4 medium:grid-cols-2">
        <SelectField
          label="Read pages with"
          value={readModelId ?? ""}
          disabled={!readModels.length}
          onChange={(event) => setReadModelId(event.target.value)}
          supportingText={
            readModels.length
              ? "The scanner icon on a PDF checks its pages: scanned or photographed pages, handwritten notes and garbled text are written out by this model into a cleaned copy (only those pages change). Charged per page read; each page is read once."
              : "No Read Pages model is enabled (Master → Add Model): PDFs whose pages need cleaning can't be cleaned until one is."
          }
        >
          {readModels.length ? null : <option value="">None enabled</option>}
          {readModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Thinking for summary"
          value={summaryThinkingLevel ?? ""}
          disabled={!thinkingLevels.length}
          onChange={(event) => setSummaryThinkingLevel(event.target.value)}
          supportingText={
            thinkingLevels.length
              ? `How much ${modelLabel} reasons before writing each part of a summary. Thinking uses the same output allowance as the summary, so more thinking leaves less room and a long part may be cut short. Low is the default.`
              : `${modelLabel || "This model"} doesn't think before answering: nothing to choose.`
          }
        >
          {thinkingLevels.length ? null : <option value="">None</option>}
          {thinkingLevels.map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="text-body-small text-on-surface-variant">
        Used for every cleaning, recorded hearing and Embed in this browser. Documents already embedded keep
        their chunks until you embed them again.
      </p>
    </div>
  );
}

/** Collapsible Chunking settings, closed by default, for the pages that embed documents. */
export function ChunkingSettingsPanel() {
  return (
    <ExpansionPanel summary={<ChunkingSummary />} icon="tune">
      <ChunkingSettingsForm />
    </ExpansionPanel>
  );
}
