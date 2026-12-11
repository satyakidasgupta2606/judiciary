import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { SelectField } from "@/shared/components/SelectField";
import { Slider } from "@/shared/components/Slider";
import { useMeta } from "@/shared/hooks/useMeta";
import { usePreferences } from "../hooks";
import { READ_PAGES_NONE } from "../preferencesContext";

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
        overlap{readModelId ? ` · ${reader ? `Read pages: ${reader}` : "No page reading"}` : ""}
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
      <div className="max-w-2xl">
        <SelectField
          label="Read pages with"
          value={readModelId ?? READ_PAGES_NONE}
          onChange={(event) => setReadModelId(event.target.value)}
          supportingText={
            readModelId && readModelId !== READ_PAGES_NONE
              ? "As soon as a PDF is uploaded, its scanned or photographed pages, pages with handwritten notes and pages whose text is garbled are written out by this model; the cleaned text is what is embedded and summarized. The scanner icon on a document downloads it as the cleaned PDF. Charged per page read; each page is read once."
              : readModels.length
                ? "No page is read: the PDF's own text is embedded as it is, so scanned, handwritten and garbled pages add little or nothing."
                : "No Read Pages model is enabled (Master → Add Model), so the PDF's own text is embedded as it is."
          }
        >
          {readModels.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label}
            </option>
          ))}
          <option value={READ_PAGES_NONE}>None: keep the PDF&apos;s own text</option>
        </SelectField>
      </div>
      <p className="text-body-small text-on-surface-variant">
        Used for every upload, recorded hearing and Embed in this browser. Documents already embedded keep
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
