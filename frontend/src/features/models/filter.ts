import type { ModelDetail, ModelTypeName } from "./types";

export type TypeFilter = "all" | ModelTypeName;

/** Matches the display name or the Model Id, ignoring case. */
export function filterModels(models: ModelDetail[], typeFilter: TypeFilter, search: string): ModelDetail[] {
  const needle = search.trim().toLowerCase();
  return models.filter(
    (model) =>
      (typeFilter === "all" || model.model_type === typeFilter) &&
      (!needle ||
        model.label.toLowerCase().includes(needle) ||
        model.provider_model_id.toLowerCase().includes(needle)),
  );
}
