import { useState, type ReactNode, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { SearchBar } from "@/shared/components/SearchBar";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { SelectField } from "@/shared/components/SelectField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import type { IconName } from "@/shared/lib/iconPaths";
import { useDeleteModel, useModels, useUpdateModel } from "../hooks";
import { filterModels, type TypeFilter } from "../filter";
import { MODEL_TYPE_LABELS, type ModelDetail, type PriceRate } from "../types";
import { ModelForm } from "./ModelForm";
import { RequireAdmin } from "./RequireAdmin";

const formatUsd = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

function SummaryItem({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1 text-body-medium whitespace-nowrap text-on-surface-variant">
      <Icon name={icon} className="size-4" />
      {children}
    </span>
  );
}

function ModelSummary({ model }: { model: ModelDetail }) {
  const rate: PriceRate | null = model.current_rate;
  const searchRate = model.current_search_rate;
  const isPerSearch = model.billing === "per_search";
  const rowCount = isPerSearch ? model.search_pricing.length : model.pricing.length;
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="flex items-center gap-2">
        <span className="text-title-medium text-primary">{model.label}</span>
        <span className="rounded-small bg-secondary-container px-2 py-0.5 text-label-small tracking-wide text-on-secondary-container uppercase">
          {MODEL_TYPE_LABELS[model.model_type]}
        </span>
        {model.is_reasoning_model ? (
          <span title="Reasoning model">
            <Icon name="psychology" className="size-4 text-on-surface-variant" />
          </span>
        ) : null}
      </span>
      <SummaryItem icon="tag">
        <code>{model.provider_model_id}</code>
      </SummaryItem>
      {isPerSearch && searchRate ? (
        <SummaryItem icon="receiptLong">
          {formatUsd(searchRate.price_usd)} per {searchRate.search_count.toLocaleString()} searches
        </SummaryItem>
      ) : !isPerSearch && rate ? (
        <>
          <SummaryItem icon="arrowDownward">
            In: {formatUsd(rate.input_usd_per_million_tokens)}/1M
          </SummaryItem>
          <SummaryItem icon="arrowUpward">
            Out: {formatUsd(rate.output_usd_per_million_tokens)}/1M
          </SummaryItem>
          {typeof rate.output_audio_usd_per_million_tokens === "number" ? (
            <SummaryItem icon="volumeUp">
              Audio in {formatUsd(rate.input_audio_usd_per_million_tokens ?? 0)} · out{" "}
              {formatUsd(rate.output_audio_usd_per_million_tokens)}/1M
            </SummaryItem>
          ) : null}
        </>
      ) : (
        <SummaryItem icon="warning">No current price</SummaryItem>
      )}
      <SummaryItem icon="calendarMonth">
        {rowCount} price row{rowCount === 1 ? "" : "s"}
      </SummaryItem>
      {!model.is_enabled ? <SummaryItem icon="info">Switched off</SummaryItem> : null}
      {!model.is_available ? <SummaryItem icon="warning">No API key</SummaryItem> : null}
    </span>
  );
}

/** One collapsible model: the summary line, and its edit form when opened. */
function ModelPanel({ model }: { model: ModelDetail }) {
  const updateModel = useUpdateModel();
  const deleteModel = useDeleteModel();
  const showSnackbar = useSnackbar();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  return (
    <li>
      <details className="group rounded-medium border border-outline-variant bg-surface-container-low">
        <summary className="state-layer flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-medium px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
          <Icon
            name="arrowDropDown"
            className="size-6 -rotate-90 text-on-surface-variant transition-transform duration-150 ease-standard group-open:rotate-0 motion-reduce:transition-none"
          />
          <ModelSummary model={model} />
        </summary>
        <div className="border-t border-outline-variant px-4 pt-4 pb-4">
          <ModelForm
            key={`${model.id}-${model.updated_at ?? ""}`}
            existingModel={model}
            isShowingGuide={false}
            submitLabel="Save Changes"
            isSaving={updateModel.isPending}
            error={updateModel.error ?? deleteModel.error}
            onSubmit={(body) =>
              updateModel.mutate(
                { modelId: model.id, body },
                { onSuccess: (saved) => showSnackbar(`${saved.label} saved`) },
              )
            }
            extraActions={
              <Button
                variant="outlined"
                icon="delete"
                className="border-error text-error"
                isLoading={deleteModel.isPending}
                onClick={() => {
                  deleteModel.reset();
                  setIsConfirmOpen(true);
                }}
              >
                Delete Model
              </Button>
            }
          />
        </div>
      </details>
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title={`Delete ${model.label}?`}
        confirmLabel="Delete"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          deleteModel.mutate(model.id, { onSuccess: () => showSnackbar(`${model.label} deleted`) });
        }}
      >
        It disappears from everyone's model picker; users who had chosen it switch to the default model.
        Answers already given keep its name. This cannot be undone (you can add it again).
      </ConfirmDialog>
    </li>
  );
}

export function ModelsPage() {
  const models = useModels();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");

  function handleSearch(event: SyntheticEvent) {
    event.preventDefault();
    setSearch(input);
  }

  const shown = filterModels(models.data ?? [], typeFilter, search);

  return (
    <div className="flex max-w-6xl flex-col gap-4 pt-4">
      <SectionHeader title="Update Model" />
      <RequireAdmin>
        <form
          role="search"
          onSubmit={handleSearch}
          className="flex flex-col gap-2 expanded:flex-row expanded:items-start"
        >
          <SelectField
            label="Model type"
            className="expanded:w-48"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
          >
            <option value="all">All types</option>
            {Object.entries(MODEL_TYPE_LABELS).map(([value, typeLabel]) => (
              <option key={value} value={value}>
                {typeLabel}
              </option>
            ))}
          </SelectField>
          <SearchBar
            className="flex-1"
            label="Search models"
            value={input}
            placeholder="Search by display name or model id…"
            onChange={(event) => setInput(event.target.value)}
          />
          <div className="flex items-center gap-2 expanded:h-14">
            <Button type="submit" icon="search">
              Search
            </Button>
            <Button
              variant="tonal"
              onClick={() => {
                setInput("");
                setSearch("");
                setTypeFilter("all");
              }}
            >
              Show All
            </Button>
          </div>
        </form>
        {models.isPending ? <LoadingState label="Loading models…" /> : null}
        <ErrorNotice
          error={models.error}
          title="Could not load the models"
          onRetry={() => void models.refetch()}
        />
        {models.isSuccess ? (
          <p className="text-body-medium text-on-surface-variant" aria-live="polite">
            <strong className="text-on-surface">{shown.length}</strong> record(s) found
          </p>
        ) : null}
        {models.isSuccess && !shown.length ? <EmptyState>No models match. Click Show All.</EmptyState> : null}
        <ul className="flex flex-col gap-2">
          {shown.map((model) => (
            <ModelPanel key={model.id} model={model} />
          ))}
        </ul>
      </RequireAdmin>
    </div>
  );
}
