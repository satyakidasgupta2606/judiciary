import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { IconButton } from "@/shared/components/IconButton";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { formatDateTime } from "@/shared/lib/format";
import { useModels, useUpdateThinkingLevels } from "../hooks";
import type { ModelDetail } from "../types";
import { RequireAdmin } from "./RequireAdmin";

type LevelRow = { key: string; order: string; name: string; value: string };

/** A sensible parameter to start from when a model has no levels yet. */
function suggestParameter(model: ModelDetail): string {
  if (model.provider === "google_genai")
    return /gemini-2\./.test(model.provider_model_id) ? "thinking_budget" : "thinking_level";
  return "reasoning_effort";
}

function toRows(model: ModelDetail): LevelRow[] {
  return model.thinking.levels.map((level, index) => ({
    key: crypto.randomUUID(),
    order: String(index + 1),
    name: level.name,
    value: level.value,
  }));
}

/** Rows sorted by their Order (then as listed); blank or invalid orders go last. */
function sortRows(rows: LevelRow[]): LevelRow[] {
  const order = (row: LevelRow) =>
    Number.isFinite(Number(row.order)) && row.order.trim() ? Number(row.order) : 1e9;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => order(a.row) - order(b.row) || a.index - b.index)
    .map(({ row }) => row);
}

function validate(parameter: string, rows: LevelRow[]): string | null {
  if (rows.length && !/^[a-z_][a-z0-9_]*$/.test(parameter.trim()))
    return "Parameter sent: lowercase letters, digits and underscores, e.g. thinking_level.";
  if (rows.some((row) => !row.name.trim() || !row.value.trim()))
    return "Every level needs a name and a value.";
  const names = rows.map((row) => row.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) return "Two levels have the same name.";
  return null;
}

function LevelsEditor({ model }: { model: ModelDetail }) {
  const updateLevels = useUpdateThinkingLevels();
  const showSnackbar = useSnackbar();
  const [parameter, setParameter] = useState(model.thinking.parameter ?? suggestParameter(model));
  const [rows, setRows] = useState<LevelRow[]>(() => toRows(model));
  const [error, setError] = useState<string | null>(null);

  const initialParameter = model.thinking.parameter ?? suggestParameter(model);
  const isChanged =
    parameter !== initialParameter ||
    JSON.stringify(rows.map(({ order, name, value }) => [order, name, value])) !==
      JSON.stringify(toRows(model).map(({ order, name, value }) => [order, name, value]));

  const setRow = (key: string, field: keyof Omit<LevelRow, "key">, text: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: text } : row)));

  function save() {
    const problem = validate(parameter, rows);
    setError(problem);
    if (problem) return;
    const sorted = sortRows(rows);
    updateLevels.mutate(
      {
        modelId: model.id,
        body: {
          parameter: sorted.length ? parameter.trim() : null,
          levels: sorted.map((row) => ({ name: row.name.trim(), value: row.value.trim() })),
        },
      },
      {
        onSuccess: (saved) => {
          setRows(toRows(saved));
          showSnackbar(`Thinking levels for ${saved.label} saved`);
        },
      },
    );
  }

  const thinking = model.thinking;
  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="Parameter sent"
        value={parameter}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        supportingText="The init_chat_model argument the level's value is passed as, e.g. thinking_level, thinking_budget, reasoning_effort."
        onChange={(event) => setParameter(event.target.value)}
      />
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-small text-on-surface-variant">
        <code>{model.provider_model_id}</code>
        <span aria-hidden="true">·</span>
        <span className="flex items-center gap-1">
          <Icon name="psychology" className="size-4" /> reasoning model
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Sent as <code>{parameter.trim() || "…"}</code>: a value of only digits (e.g. 512, or -1) goes as a
          number, anything else as text.
        </span>
        {thinking.updated_by ? (
          <>
            <span aria-hidden="true">·</span>
            <span>
              last saved by {thinking.updated_by}
              {thinking.updated_at ? ` on ${formatDateTime(thinking.updated_at)}` : ""}
            </span>
          </>
        ) : null}
      </p>

      {rows.length ? (
        <table className="w-full border-separate border-spacing-y-2">
          <caption className="sr-only">Thinking levels of {model.label}</caption>
          <thead>
            <tr className="text-left text-title-small">
              <th scope="col" className="w-24 px-1">
                Order
              </th>
              <th scope="col" className="px-1">
                Level name
              </th>
              <th scope="col" className="px-1">
                Value sent
              </th>
              <th scope="col" className="w-14">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.key} className="align-top">
                <td className="px-1">
                  <TextField
                    label="Order"
                    type="number"
                    min={1}
                    step={1}
                    value={row.order}
                    onChange={(event) => setRow(row.key, "order", event.target.value)}
                  />
                </td>
                <td className="px-1">
                  <TextField
                    label="Level name"
                    value={row.name}
                    maxLength={40}
                    placeholder="e.g. Low"
                    onChange={(event) => setRow(row.key, "name", event.target.value)}
                  />
                </td>
                <td className="px-1">
                  <TextField
                    label="Value sent"
                    value={row.value}
                    maxLength={40}
                    placeholder="e.g. low or 1024"
                    spellCheck={false}
                    onChange={(event) => setRow(row.key, "value", event.target.value)}
                  />
                </td>
                <td className="pt-2 text-center">
                  <IconButton
                    icon="close"
                    label={`Remove level ${row.name || index + 1}`}
                    className="text-error"
                    onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState>No levels: this model gets no thinking setting and uses its own default.</EmptyState>
      )}

      {error ? (
        <p role="alert" className="px-4 text-body-small text-error">
          {error}
        </p>
      ) : null}
      <ErrorNotice error={updateLevels.error} title="Could not save the thinking levels" />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outlined"
          icon="add"
          className="mr-auto"
          disabledReason={rows.length >= 12 ? "A model can have up to 12 levels." : null}
          onClick={() =>
            setRows((current) => [
              ...current,
              { key: crypto.randomUUID(), order: String(current.length + 1), name: "", value: "" },
            ])
          }
        >
          Add level
        </Button>
        <Button
          variant="text"
          className="text-error"
          disabledReason={rows.length ? null : "There are no levels to remove."}
          onClick={() => setRows([])}
        >
          Remove all
        </Button>
        <Button
          icon="save"
          isLoading={updateLevels.isPending}
          disabledReason={isChanged ? null : "Nothing has changed yet."}
          onClick={save}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

/**
 * Master -> Thinking Levels (admins): for each reasoning model, the levels its
 * provider accepts. The Thinking dropdown in the side panel offers exactly these
 * names, in this order.
 */
export function ThinkingLevelsPage() {
  const models = useModels();
  const reasoningModels = (models.data ?? []).filter(
    (model) => model.is_reasoning_model && model.model_type !== "embed",
  );
  const [chosenId, setChosenId] = useState<string | null>(null);
  const model = reasoningModels.find((item) => item.id === chosenId) ?? reasoningModels[0];

  return (
    <div className="flex max-w-6xl flex-col gap-4 pt-4">
      <SectionHeader
        title="Thinking Levels"
        supportingText="Pick a reasoning model and list the thinking levels its provider accepts. The Thinking dropdown in the side panel offers exactly these names, in this order, for Ask AI and Analyze Judgement. Background calls (Analyze Judgement's part-by-part notes) use the level named BACKGROUND_THINKING_LEVEL in backend/.env, or this model's first level. A model with no levels gets no thinking setting: it uses its own default."
      />
      <RequireAdmin>
        {models.isPending ? <LoadingState label="Loading models…" /> : null}
        <ErrorNotice
          error={models.error}
          title="Could not load the models"
          onRetry={() => void models.refetch()}
        />
        {models.isSuccess && !model ? (
          <EmptyState>
            No reasoning models. Set Reasoning Model to Yes on a model under Master → Update Model first.
          </EmptyState>
        ) : null}
        {model ? (
          <Card variant="outlined" className="flex flex-col gap-4">
            <SelectField
              label="Model"
              value={model.id}
              supportingText="Only models with Reasoning Model = Yes are listed. A Rank model ranks with its Off level, or else its first level."
              onChange={(event) => setChosenId(event.target.value)}
            >
              {reasoningModels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {item.model_type === "rerank" ? " (Rank)" : ""} — {item.thinking.levels.length} level(s)
                </option>
              ))}
            </SelectField>
            {/* Keyed by model and save time: switching model or saving starts from the stored levels. */}
            <LevelsEditor key={`${model.id}-${model.thinking.updated_at ?? ""}`} model={model} />
          </Card>
        ) : null}
      </RequireAdmin>
    </div>
  );
}
