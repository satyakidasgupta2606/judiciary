import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Slider } from "@/shared/components/Slider";
import { useMeta } from "@/shared/hooks/useMeta";
import { usePreferences } from "../hooks";

// Used only until the server's limits arrive (GET /meta).
const DEFAULT_SIZE_RANGE = { min: 50, max: 6000 };
const DEFAULT_OVERLAP_RANGE = { min: 0, max: 2000 };

/** "Chunking settings  2,000 characters · 350 overlap": the collapsed panel's header. */
function ChunkingSummary() {
  const { chunkSizeChars, chunkOverlapChars } = usePreferences();
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      Chunking settings
      <span className="text-body-small text-on-surface-variant">
        {chunkSizeChars.toLocaleString("en-IN")} characters · {chunkOverlapChars.toLocaleString("en-IN")}{" "}
        overlap
      </span>
    </span>
  );
}

/** How documents are split before embedding: chunk size and overlap. */
export function ChunkingSettingsForm() {
  const meta = useMeta();
  const { chunkSizeChars, setChunkSizeChars, chunkOverlapChars, setChunkOverlapChars } = usePreferences();
  const sizeRange = meta.data?.chunk_size_chars ?? DEFAULT_SIZE_RANGE;
  const overlapRange = meta.data?.chunk_overlap_chars ?? DEFAULT_OVERLAP_RANGE;
  // The slider always shows the full 0-2,000 range; the overlap must stay below the chunk
  // size, so a value past that stops just under it (and the note below says so).
  const overlapCap = chunkSizeChars - 1;
  const isCapped = overlapCap < overlapRange.max;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Slider
          label="Chunk Size (characters)"
          value={chunkSizeChars}
          min={sizeRange.min}
          max={sizeRange.max}
          onChange={setChunkSizeChars}
        />
        <p className="text-body-small text-on-surface-variant">
          Smaller chunks (closer to one verse/paragraph) tend to give sharper, more focused retrieval — but
          produce many more chunks to embed, taking longer and using more of your embedding quota.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <Slider
          label="Chunk Overlap (characters)"
          value={chunkOverlapChars}
          min={overlapRange.min}
          max={overlapRange.max}
          onChange={(chars) => setChunkOverlapChars(Math.min(chars, overlapCap))}
          warning="Set it to 1/6th of chunk size"
        />
        {isCapped ? (
          <p className="text-body-small text-on-surface-variant">
            The overlap must be less than the chunk size, so it can go up to{" "}
            {overlapCap.toLocaleString("en-IN")} now.
          </p>
        ) : null}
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
