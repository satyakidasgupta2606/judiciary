import { Checkbox } from "@/shared/components/Checkbox";
import { SelectField } from "@/shared/components/SelectField";
import { useMeta } from "@/shared/hooks/useMeta";
import { usePreferences } from "@/features/preferences/hooks";

/** Scan first: input PDFs not cleaned yet are cleaned, as the scanner icon does. */
export function ScanSettings({
  isScanning,
  onChange,
}: {
  isScanning: boolean;
  onChange: (on: boolean) => void;
}) {
  const meta = useMeta();
  const { readModelId, setReadModelId } = usePreferences();
  const readModels = (meta.data?.read_pages_models ?? []).filter((model) => model.is_available);
  return (
    <div className="grid items-start gap-3 medium:grid-cols-2">
      <Checkbox
        label="Scan the input PDFs first"
        supportingText="Pages that are scanned, photographed, handwritten or garbled are read by the model and cleaned before drafting (only PDFs not scanned yet; charged per page read)."
        checked={isScanning}
        onChange={(event) => onChange(event.target.checked)}
      />
      <SelectField
        label="Read pages with"
        value={readModelId ?? ""}
        disabled={!isScanning || !readModels.length}
        onChange={(event) => setReadModelId(event.target.value)}
        supportingText={
          readModels.length
            ? "The model that reads the pages that need cleaning."
            : "No Read Pages model is enabled (Master → Add Model): PDFs that need cleaning can't be scanned."
        }
      >
        {readModels.length ? null : <option value="">None enabled</option>}
        {readModels.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label}
          </option>
        ))}
      </SelectField>
    </div>
  );
}
