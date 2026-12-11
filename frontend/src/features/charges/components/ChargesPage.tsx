import { DateField } from "@/shared/components/DateField";
import { isIsoDate, toDisplayDate } from "@/shared/lib/dateInput";
import { useState } from "react";
import { RequireAdmin } from "@/features/models/components/RequireAdmin";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { IconButton } from "@/shared/components/IconButton";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { StatusChip } from "@/shared/components/StatusChip";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { formatDateTime } from "@/shared/lib/format";
import { describeTopUp } from "../format";
import { useCharges, useUpdateCharges } from "../hooks";
import type { Charges } from "../types";

type ChargeField = "service_charge_percent" | "gst_percent" | "usd_to_inr_rate" | "effective_date";
type ChargeRow = Record<ChargeField, string> & { key: string; isLocked: boolean; isInEffect: boolean };

// Same limits as the API (config.CHARGES_ROW_MAX_COUNT, CHARGE_PERCENT_MAX); the API checks again.
const ROW_MAX_COUNT = 50;
const PERCENT_MAX = 100;

const NUMBER_FIELDS: { field: Exclude<ChargeField, "effective_date">; label: string; step: string }[] = [
  { field: "service_charge_percent", label: "Service charge %", step: "0.01" },
  { field: "gst_percent", label: "GST %", step: "0.01" },
  { field: "usd_to_inr_rate", label: "US$ → ₹ rate", step: "0.0001" },
];

/** "2026-11-30" -> "2026-12-01". */
function getNextDay(isoDate: string): string {
  const day = new Date(`${isoDate}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

function toRows(charges: Charges): ChargeRow[] {
  return charges.rows.map((row) => ({
    key: crypto.randomUUID(),
    service_charge_percent: String(row.service_charge_percent),
    gst_percent: String(row.gst_percent),
    usd_to_inr_rate: String(row.usd_to_inr_rate),
    effective_date: row.effective_date,
    isLocked: row.is_locked,
    isInEffect: row.is_in_effect,
  }));
}

const toComparable = (rows: ChargeRow[]) =>
  JSON.stringify(
    rows.map((row) => [row.service_charge_percent, row.gst_percent, row.usd_to_inr_rate, row.effective_date]),
  );

/** First problem with the new or changed rows, checked before sending (the server checks again). */
function validate(rows: ChargeRow[], today: string): string | null {
  for (const row of rows.filter((item) => !item.isLocked)) {
    if (NUMBER_FIELDS.some(({ field }) => row[field].trim() === "" || !Number.isFinite(Number(row[field]))))
      return "Every row needs a service charge, GST and rate.";
    const [serviceCharge, gst, rate] = [row.service_charge_percent, row.gst_percent, row.usd_to_inr_rate].map(
      Number,
    );
    const isPercent = (value: number | undefined) =>
      value !== undefined && value >= 0 && value <= PERCENT_MAX;
    if (!isPercent(serviceCharge) || !isPercent(gst))
      return `Percentages must be between 0 and ${PERCENT_MAX}.`;
    if (rate === undefined || rate <= 0) return "The US$ → ₹ rate must be more than 0.";
    if (!row.effective_date) return "Every row needs an effective date.";
    if (!isIsoDate(row.effective_date)) return "Enter each effective date as dd/mm/yyyy.";
    if (row.effective_date < today)
      return `A new or changed row must take effect on ${toDisplayDate(today)} or later.`;
  }
  const dates = rows.map((row) => row.effective_date);
  if (new Set(dates).size !== dates.length) return "Two rows have the same effective date.";
  return null;
}

function TopUpSentence({ charges }: { charges: Charges }) {
  const example = charges.in_effect_example;
  if (!example) return <p className="text-body-medium text-error">No row is in effect today.</p>;
  const parts = describeTopUp(example);
  return (
    <p className="text-body-medium">
      In effect today (since {example.effective_date}): a {parts.topUp} top-up — service charge{" "}
      {parts.serviceCharge} + GST {parts.gst} (on {parts.gstBase}) = the user pays{" "}
      <strong>{parts.total}</strong> ({parts.totalInr} at {parts.rate} per US$), and {parts.topUp} is added to
      the balance.
    </p>
  );
}

function ChargesEditor({ charges }: { charges: Charges }) {
  const updateCharges = useUpdateCharges();
  const showSnackbar = useSnackbar();
  const [rows, setRows] = useState<ChargeRow[]>(() => toRows(charges));
  const [error, setError] = useState<string | null>(null);
  const isChanged = toComparable(rows) !== toComparable(toRows(charges));

  const setValue = (key: string, field: ChargeField, value: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  function addRow() {
    const latest = rows.at(-1);
    setRows((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        service_charge_percent: latest?.service_charge_percent ?? "",
        gst_percent: latest?.gst_percent ?? "",
        usd_to_inr_rate: latest?.usd_to_inr_rate ?? "",
        // Tomorrow by default: a row for today is locked as soon as it is saved.
        effective_date: getNextDay(charges.today),
        isLocked: false,
        isInEffect: false,
      },
    ]);
  }

  function save() {
    const problem = validate(rows, charges.today);
    setError(problem);
    if (problem) return;
    updateCharges.mutate(
      {
        rows: rows.map((row) => ({
          service_charge_percent: Number(row.service_charge_percent),
          gst_percent: Number(row.gst_percent),
          usd_to_inr_rate: Number(row.usd_to_inr_rate),
          effective_date: row.effective_date,
        })),
      },
      {
        onSuccess: (saved) => {
          setRows(toRows(saved));
          showSnackbar("Charges saved");
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-title-medium">Schedule</h3>
          <p className="text-body-small text-on-surface-variant">
            Rows already in effect are locked. A new or changed row takes effect on {charges.today} or later.
          </p>
        </div>
        <Button
          variant="outlined"
          icon="add"
          disabledReason={
            rows.length >= ROW_MAX_COUNT ? `The schedule can hold up to ${ROW_MAX_COUNT} rows.` : null
          }
          onClick={addRow}
        >
          Add row
        </Button>
      </div>

      <ol className="flex flex-col gap-3">
        {rows.map((row, index) => {
          const lockedReason = row.isLocked
            ? "Already in effect: add a new row to change the charges."
            : undefined;
          return (
            <li key={row.key}>
              <div
                role="group"
                aria-label={`Charges row ${index + 1}${row.isInEffect ? " (in effect)" : ""}`}
                className="grid grid-cols-2 items-center gap-3 expanded:grid-cols-[repeat(4,minmax(0,1fr))_8rem]"
              >
                {NUMBER_FIELDS.map(({ field, label, step }) => (
                  <TextField
                    key={field}
                    label={label}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={step}
                    value={row[field]}
                    disabled={row.isLocked}
                    title={lockedReason}
                    onChange={(event) => setValue(row.key, field, event.target.value)}
                  />
                ))}
                <DateField
                  label="Effective Date"
                  min={row.isLocked ? undefined : charges.today}
                  value={row.effective_date}
                  disabled={row.isLocked}
                  title={lockedReason}
                  onChange={(value) => setValue(row.key, "effective_date", value)}
                />
                {row.isLocked ? (
                  <span
                    className="flex min-h-12 items-center gap-2 text-on-surface-variant"
                    title={lockedReason}
                  >
                    <Icon name="lock" className="size-6" />
                    <span className="sr-only">Locked: {lockedReason}</span>
                    {row.isInEffect ? (
                      <StatusChip tone="success" icon="checkCircle" label="In effect" />
                    ) : null}
                  </span>
                ) : (
                  <IconButton
                    icon="close"
                    label={`Remove charges row ${index + 1}`}
                    className="text-error"
                    onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <TopUpSentence charges={charges} />

      {error ? (
        <p role="alert" className="px-4 text-body-small text-error">
          {error}
        </p>
      ) : null}
      <ErrorNotice error={updateCharges.error} title="Could not save the charges" />
      <div>
        <Button
          icon="save"
          isLoading={updateCharges.isPending}
          disabledReason={isChanged ? null : "Nothing has changed yet."}
          onClick={save}
        >
          Save
        </Button>
      </div>
      {charges.updated_at ? (
        <p className="text-body-small text-on-surface-variant">
          Last changed {formatDateTime(charges.updated_at)}
          {charges.updated_by ? ` by ${charges.updated_by}` : ""}.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Master -> Charges (admins): the service charge, GST and US$ -> ₹ rate added to every balance
 * top-up. Dated rows; the row in effect on the day of payment applies.
 */
export function ChargesPage() {
  const charges = useCharges();
  return (
    <div className="flex max-w-5xl flex-col gap-4 pt-4">
      <SectionHeader
        title="Charges"
        supportingText="Added to every balance top-up, at the row in effect on the day of payment; the total is charged in rupees at that row's US$ → ₹ rate. The user's balance is credited the amount itself; the AI's usage is then deducted at the providers' actual prices (Master → Add / Update Model)."
      />
      <RequireAdmin>
        {charges.isPending ? <LoadingState label="Loading charges…" /> : null}
        <ErrorNotice
          error={charges.error}
          title="Could not load the charges"
          onRetry={() => void charges.refetch()}
        />
        {charges.data ? (
          <Card variant="outlined">
            {/* Keyed by save time: after a save the editor starts from what was stored. */}
            <ChargesEditor key={charges.data.updated_at ?? "unsaved"} charges={charges.data} />
          </Card>
        ) : null}
      </RequireAdmin>
    </div>
  );
}
