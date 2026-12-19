import { isIsoDate } from "@/shared/lib/dateInput";
import { useState, type ReactNode, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { Checkbox } from "@/shared/components/Checkbox";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Notice } from "@/shared/components/Notice";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { getLocalToday } from "../dates";
import {
  BILLING_LABELS,
  MODEL_TYPE_LABELS,
  type Billing,
  type ModelCreate,
  type ModelDetail,
  type ModelTypeName,
} from "../types";
import { getMinimum, type PricingField } from "../pricing";
import { PricingSchedule, type PricingRow } from "./PricingSchedule";

type ModelFormProps = {
  existingModel?: ModelDetail;
  isSaving: boolean;
  error: unknown;
  submitLabel: string;
  onSubmit: (body: ModelCreate) => void;
  onCancel?: () => void;
  /** The explanation banner; shown on Add Model, left out when editing in a list. */
  isShowingGuide?: boolean;
  /** More buttons next to the submit button (e.g. Delete Model). */
  extraActions?: ReactNode;
};

type ReasoningChoice = "" | "yes" | "no";
type FieldErrors = Partial<Record<"is_reasoning_model" | "provider_model_id" | "label" | "pricing", string>>;

const MODEL_ID_PATTERN = /^[a-z_]+:\S.*$/;

const TOKEN_FIELDS: PricingField[] = [
  { field: "input_usd_per_million_tokens", label: "Input Price (US$)", placeholder: "0.10", isPrice: true },
  { field: "input_token_limit", label: "Input Token Limit", placeholder: "1000000", isPrice: false },
  { field: "output_usd_per_million_tokens", label: "Output Price (US$)", placeholder: "0.40", isPrice: true },
  { field: "output_token_limit", label: "Output Token Limit", placeholder: "65536", isPrice: false },
];
// Live Voice models (Gemini Live) price sound and pictures apart from text.
const LIVE_VOICE_FIELDS: PricingField[] = [
  {
    field: "input_usd_per_million_tokens",
    label: "Text in (US$)",
    placeholder: "0.75",
    isPrice: true,
  },
  {
    field: "input_audio_usd_per_million_tokens",
    label: "Audio in (US$)",
    placeholder: "3.00",
    isPrice: true,
  },
  {
    field: "input_video_usd_per_million_tokens",
    label: "Image/video in (US$)",
    placeholder: "1.00",
    isPrice: true,
  },
  { field: "input_token_limit", label: "Input Token Limit", placeholder: "131072", isPrice: false },
  {
    field: "output_usd_per_million_tokens",
    label: "Text out (US$)",
    placeholder: "4.50",
    isPrice: true,
  },
  {
    field: "output_audio_usd_per_million_tokens",
    label: "Audio out (US$)",
    placeholder: "12.00",
    isPrice: true,
  },
  { field: "output_token_limit", label: "Output Token Limit", placeholder: "65536", isPrice: false },
];
// Embed models write no output, so their output price and limit may be 0.
const EMBED_TOKEN_FIELDS: PricingField[] = TOKEN_FIELDS.map((item) =>
  item.field === "output_token_limit" ? { ...item, minimum: 0, placeholder: "0" } : item,
);
const SEARCH_FIELDS: PricingField[] = [
  { field: "price_usd", label: "Price (US$)", placeholder: "2.00", isPrice: true },
  { field: "search_count", label: "Per searches", placeholder: "1000", isPrice: false },
];
const PRICING_NOTES: Record<Billing, string> = {
  per_token: "Prices are US$ per 1 million tokens.",
  per_search:
    "Price (US$) is for every 'Per searches' searches, e.g. 2.00 per 1000. Cohere counts up to 100 passages as one search.",
};

/** Model Type help, per type. */
const MODEL_TYPE_HELP: Record<ModelTypeName, string> = {
  chat: "A chat model: listed in the model picker for Ask AI and Analyze Judgement.",
  embed:
    "The embedding model: turns document text and questions into vectors for search. Only one Embed model can be enabled; changing it means embedding every document again. Google models only.",
  transcribe:
    "Turns a hearing recording into text (Court Proceedings → Transcribe recording), with speaker labels or the case's names. Only one can be enabled; with none, OpenAI Whisper is used free of charge. Google models only, e.g. google_genai:gemini-3.5-transcribe. Prices per 1M tokens: Google counts 25 tokens per second of audio.",
  live_transcribe:
    "Writes down speech as it is spoken (Court Room → Dictate, \u201cGemini live\u201d), charged to the Lead Judge. Only one can be enabled; with none, only the browser's free dictation is offered. Google models only, e.g. google_genai:gemini-3.5-transcribe-live. Prices per 1M tokens: Google counts 25 tokens per second of audio.",
  live_voice:
    "Speaks the AI advocate's words aloud in a hearing (Court Room → AI advocate, and AI answers to the bench): everyone in the hearing hears it as it is written, and an AI argument keeps it as its recording. Charged to the Lead Judge. Only one can be enabled; with none, AI arguments are text only. Google Gemini Live models only, e.g. google_genai:gemini-live-1. Prices per 1M tokens: Google counts audio by its length.",
  read_pages:
    "Reads PDF pages that are images (scanned annexures, photos, handwritten Hindi minutes) or whose text is garbled, when a document is embedded: transcribes them in their own script with an English translation, and describes photos and charts. Each page is read once per model. Several can be enabled: Documents → Chunking settings → Read pages with chooses one for each upload or Embed; with none, image pages stay unread. A Google or OpenAI model that reads images, e.g. google_genai:gemini-3.5-flash-lite.",
  rerank:
    "A reranker: listed in \u201cRank passages with\u201d under Retrieval settings on Ask AI and Analyze Judgement. Not a chat model. Model Id starts with cohere: (e.g. cohere:rerank-v3.5) or a chat provider such as google_genai: (the model grades the passages).",
};

const newRow = (fields: PricingField[], effectiveDate = getLocalToday()): PricingRow => ({
  key: crypto.randomUUID(),
  effective_date: effectiveDate,
  ...Object.fromEntries(fields.map(({ field }) => [field, ""])),
});

const toRows = (fields: PricingField[], lines: Record<string, unknown>[]): PricingRow[] =>
  lines.length
    ? lines.map((line) => ({
        key: crypto.randomUUID(),
        effective_date: String(line.effective_date),
        ...Object.fromEntries(
          fields.map(({ field }) => {
            const value = line[field];
            return [field, typeof value === "number" || typeof value === "string" ? String(value) : ""];
          }),
        ),
      }))
    : [newRow(fields)];

function validatePricing(
  fields: PricingField[],
  rows: PricingRow[],
): { message?: string; rowErrors: Record<string, string> } {
  const rowErrors: Record<string, string> = {};
  for (const row of rows) {
    const isComplete = [...fields.map(({ field }) => row[field] ?? ""), row.effective_date].every(
      (value) => value.trim() !== "",
    );
    const prices = fields.filter((item) => item.isPrice).map(({ field }) => Number(row[field]));
    const isBelowMinimum = fields.some((item) => !item.isPrice && Number(row[item.field]) < getMinimum(item));
    const counts = fields.filter((item) => !item.isPrice).map(({ field }) => Number(row[field]));
    if (!isComplete) rowErrors[row.key] = "Fill in every field of this line.";
    else if (!isIsoDate(row.effective_date)) rowErrors[row.key] = "Enter the effective date as dd/mm/yyyy.";
    else if (prices.some((price) => !Number.isFinite(price) || price < 0))
      rowErrors[row.key] = "Prices must be 0 or more.";
    else if (counts.some((count) => !Number.isInteger(count)) || isBelowMinimum)
      rowErrors[row.key] = fields.some((item) => item.minimum === 0)
        ? "Limits must be whole numbers: Input Token Limit 1 or more, Output Token Limit 0 or more."
        : "Limits and search counts must be whole numbers of 1 or more.";
  }
  const dates = rows.map((row) => row.effective_date);
  if (new Set(dates).size !== dates.length)
    return { message: "Two lines have the same effective date.", rowErrors };
  if (!dates.some((date) => date && date <= getLocalToday()))
    return { message: "At least one line must be dated today or earlier.", rowErrors };
  return { rowErrors };
}

const toLines = (fields: PricingField[], rows: PricingRow[]) =>
  rows.map((row) => ({
    effective_date: row.effective_date,
    ...Object.fromEntries(fields.map(({ field }) => [field, Number(row[field])])),
  }));

/**
 * Add or update one model: type, whether it reasons, the init_chat_model id, the
 * display name and a dated pricing schedule. The registry id is set when the model
 * is added and never changes.
 */
export function ModelForm({
  existingModel,
  isSaving,
  error,
  submitLabel,
  onSubmit,
  onCancel,
  isShowingGuide = true,
  extraActions,
}: ModelFormProps) {
  const [modelType, setModelType] = useState<ModelTypeName>(existingModel?.model_type ?? "chat");
  const [reasoning, setReasoning] = useState<ReasoningChoice>(
    existingModel ? (existingModel.is_reasoning_model ? "yes" : "no") : "",
  );
  const [providerModelId, setProviderModelId] = useState(existingModel?.provider_model_id ?? "");
  const [label, setLabel] = useState(existingModel?.label ?? "");
  const [isEnabled, setIsEnabled] = useState(existingModel?.is_enabled ?? true);
  const [billing, setBilling] = useState<Billing>(existingModel?.billing ?? "per_token");
  // Both schedules are kept while editing, so switching Billing back and forth loses nothing.
  const [tokenRows, setTokenRows] = useState<PricingRow[]>(
    () => toRows(LIVE_VOICE_FIELDS, existingModel?.pricing ?? []), // every token field: switching type loses nothing
  );
  const [searchRows, setSearchRows] = useState<PricingRow[]>(() =>
    toRows(SEARCH_FIELDS, existingModel?.search_pricing ?? []),
  );
  // Only Rank models can be billed per search.
  const activeBilling: Billing = modelType === "rerank" ? billing : "per_token";
  const fields =
    activeBilling === "per_search"
      ? SEARCH_FIELDS
      : modelType === "embed"
        ? EMBED_TOKEN_FIELDS
        : modelType === "live_voice"
          ? LIVE_VOICE_FIELDS
          : TOKEN_FIELDS;
  const rows = activeBilling === "per_search" ? searchRows : tokenRows;
  const setRows = activeBilling === "per_search" ? setSearchRows : setTokenRows;
  const [errors, setErrors] = useState<FieldErrors>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const pricing = validatePricing(fields, rows);
    const nextErrors: FieldErrors = {};
    if (!reasoning) nextErrors.is_reasoning_model = "Choose Yes or No.";
    if (!MODEL_ID_PATTERN.test(providerModelId.trim()))
      nextErrors.provider_model_id = "Use provider:model-name, e.g. google_genai:gemini-2.5-pro.";
    if (!label.trim()) nextErrors.label = "Enter the name users will see.";
    if (pricing.message) nextErrors.pricing = pricing.message;
    setErrors(nextErrors);
    setRowErrors(pricing.rowErrors);
    if (Object.keys(nextErrors).length || Object.keys(pricing.rowErrors).length) return;

    onSubmit({
      model_type: modelType,
      is_reasoning_model: reasoning === "yes",
      provider_model_id: providerModelId.trim(),
      label: label.trim(),
      is_enabled: isEnabled,
      billing: activeBilling,
      ...(activeBilling === "per_search"
        ? { pricing: [], search_pricing: toLines(SEARCH_FIELDS, searchRows) as ModelCreate["search_pricing"] }
        : { pricing: toLines(fields, tokenRows) as ModelCreate["pricing"], search_pricing: [] }),
    });
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      {isShowingGuide ? (
        <Notice tone="warning" title="How models are called and priced">
          <strong>Model Id</strong> is the technical identifier used to call the LLM: the exact string passed
          to <code>init_chat_model()</code>, as <code>provider:model-name</code>.{" "}
          <strong>Pricing Schedule</strong> is one or more dated rates; the one with the latest Effective Date
          that has already arrived is the current rate. Providers often announce price changes in advance, so
          you can add those lines ahead of time. At least one line must be dated today or earlier.
        </Notice>
      ) : null}

      <SelectField
        label="Model Type"
        value={modelType}
        supportingText={MODEL_TYPE_HELP[modelType]}
        onChange={(event) => setModelType(event.target.value as ModelTypeName)}
      >
        {Object.entries(MODEL_TYPE_LABELS).map(([value, typeLabel]) => (
          <option key={value} value={value}>
            {typeLabel}
          </option>
        ))}
      </SelectField>
      {modelType === "rerank" ? (
        <SelectField
          label="Billing"
          value={billing}
          supportingText="Per search for hosted rerankers (Cohere); per token for a chat model that grades the passages."
          onChange={(event) => setBilling(event.target.value as Billing)}
        >
          {Object.entries(BILLING_LABELS).map(([value, billingLabel]) => (
            <option key={value} value={value}>
              {billingLabel}
            </option>
          ))}
        </SelectField>
      ) : null}
      <SelectField
        label="Reasoning Model"
        value={reasoning}
        required
        error={errors.is_reasoning_model}
        supportingText="Yes if the model thinks before answering (e.g. Gemini 2.5 / 3, OpenAI gpt-5 and o-series, Qwen3). Yes lets you give it thinking levels under Master → Thinking Levels; No sends no thinking setting."
        onChange={(event) => setReasoning(event.target.value as ReasoningChoice)}
      >
        <option value="" disabled>
          — choose —
        </option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </SelectField>
      <div className="grid items-start gap-4 expanded:grid-cols-2">
        <TextField
          label="Model Id"
          value={providerModelId}
          required
          maxLength={120}
          placeholder="provider:model-name"
          autoComplete="off"
          spellCheck={false}
          error={errors.provider_model_id}
          supportingText={
            modelType === "rerank"
              ? "e.g. cohere:rerank-v3.5 (Reasoning Model: No), or google_genai:gemini-2.5-flash-lite to grade passages"
              : modelType === "read_pages"
                ? "e.g. google_genai:gemini-3.5-flash-lite"
                : modelType === "live_voice"
                  ? "e.g. google_genai:gemini-live-1"
                  : modelType === "transcribe" || modelType === "live_transcribe"
                    ? `e.g. google_genai:gemini-3.5-transcribe${modelType === "live_transcribe" ? "-live" : ""}`
                    : "Providers: google_genai, openai, groq (cohere for Rank only). e.g. google_genai:gemini-2.5-flash-lite, openai:gpt-4.1, groq:qwen/qwen3-32b"
          }
          onChange={(event) => setProviderModelId(event.target.value)}
        />
        <TextField
          label="Display Name"
          value={label}
          required
          maxLength={60}
          placeholder="Gemini 2.5 Flash Lite"
          error={errors.label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </div>

      <PricingSchedule
        fields={fields}
        note={
          modelType === "live_voice"
            ? "Prices are US$ per 1 million tokens. Gemini Live prices text, audio and image/video apart: the AI advocate's voice is audio output (Google counts about 25 tokens a second); the words it reads are text input."
            : PRICING_NOTES[activeBilling]
        }
        rows={rows}
        rowErrors={rowErrors}
        error={errors.pricing}
        onChange={(key, field, value) =>
          setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)))
        }
        onAdd={() => setRows((current) => [...current, newRow(fields, "")])}
        onRemove={(key) => setRows((current) => current.filter((row) => row.key !== key))}
      />

      {existingModel ? (
        <Checkbox
          label="Enabled"
          checked={isEnabled}
          supportingText="Switched-off models disappear from everyone's model picker."
          onChange={(event) => setIsEnabled(event.target.checked)}
        />
      ) : null}
      <ErrorNotice error={error} title="Could not save the model" />
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-body-small text-on-surface-variant">* Required</p>
        {onCancel ? (
          <Button variant="text" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        {extraActions}
        <Button type="submit" icon={existingModel ? "save" : "add"} isLoading={isSaving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
