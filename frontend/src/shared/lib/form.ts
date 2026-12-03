/** A trimmed text value from FormData (files and missing fields become ""). */
export function getFormText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}
