import { DateField } from "@/shared/components/DateField";
import { useId } from "react";
import { Button } from "@/shared/components/Button";
import { IconButton } from "@/shared/components/IconButton";
import { TextField } from "@/shared/components/TextField";
import { cn } from "@/shared/lib/cn";
import { getMinimum, type PricingField } from "../pricing";

/** One dated pricing line as typed: every value is a string until it is sent. */
export type PricingRow = { key: string; effective_date: string } & Record<string, string>;

type PricingScheduleProps = {
  fields: PricingField[];
  note: string;
  rows: PricingRow[];
  rowErrors: Record<string, string>;
  error?: string | undefined;
  onChange: (key: string, field: string, value: string) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
};

// Full class names for the scanner (no runtime-built classes): value columns + date, then remove.
const COLUMN_CLASSES: Record<number, string> = {
  2: "expanded:grid-cols-[repeat(3,minmax(0,1fr))_auto]",
  4: "expanded:grid-cols-[repeat(5,minmax(0,1fr))_auto]",
  7: "expanded:grid-cols-4", // Live Voice: input line, output line + date, then remove
};

/** Dated pricing lines: one row per rate, with Add Line Item and a remove button per row. */
export function PricingSchedule({
  fields,
  note,
  rows,
  rowErrors,
  error,
  onChange,
  onAdd,
  onRemove,
}: PricingScheduleProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 id={headingId} className="text-title-medium">
            Pricing Schedule
          </h3>
          <p className="text-body-small text-on-surface-variant">{note}</p>
        </div>
        <Button variant="outlined" icon="add" onClick={onAdd}>
          Add Line Item
        </Button>
      </div>
      <ol className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <li key={row.key} className="flex flex-col gap-1">
            <div
              role="group"
              aria-label={`Pricing line ${index + 1}`}
              className={cn("grid grid-cols-2 items-start gap-3", COLUMN_CLASSES[fields.length])}
            >
              {fields.map((pricingField) => {
                const { field, label, placeholder, isPrice } = pricingField;
                return (
                  <TextField
                    key={field}
                    label={label}
                    type="number"
                    inputMode={isPrice ? "decimal" : "numeric"}
                    min={getMinimum(pricingField)}
                    step={isPrice ? "0.0001" : "1"}
                    placeholder={placeholder}
                    value={row[field] ?? ""}
                    aria-invalid={rowErrors[row.key] ? true : undefined}
                    onChange={(event) => onChange(row.key, field, event.target.value)}
                  />
                );
              })}
              <DateField
                label="Effective Date"
                value={row.effective_date}
                isInvalid={Boolean(rowErrors[row.key])}
                onChange={(value) => onChange(row.key, "effective_date", value)}
              />
              <IconButton
                icon="close"
                label={`Remove pricing line ${index + 1}`}
                className="self-center text-error"
                disabledReason={rows.length === 1 ? "A schedule needs at least one line." : null}
                onClick={() => onRemove(row.key)}
              />
            </div>
            {rowErrors[row.key] ? (
              <p role="alert" className="px-4 text-body-small text-error">
                Line {index + 1}: {rowErrors[row.key]}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      {error ? (
        <p role="alert" className="px-4 text-body-small text-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
