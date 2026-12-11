/**
 * Dates typed as dd/mm/yyyy. Forms hold a date as YYYY-MM-DD (what the API takes), "" when
 * empty, or, while it is half typed or impossible (31/02/2026), the text as typed: so a form
 * can tell "empty" from "not a date yet" with `isIsoDate`.
 */

const pad = (n: number) => String(n).padStart(2, "0");

export const DATE_FORMAT_ERROR = "Enter the date as dd/mm/yyyy.";

/** A real calendar date written YYYY-MM-DD. */
export function isIsoDate(text: string | null | undefined): text is string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? "");
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** "" or a valid date is fine; anything else is a half-typed or impossible date. */
export const isDateValueValid = (value: string) => value === "" || isIsoDate(value);

/** "1962-02-10" -> "10/02/1962". Text that isn't an ISO date is shown as it is. */
export function toDisplayDate(value: string): string {
  if (!isIsoDate(value)) return value;
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

/** "10/02/1962", "10-2-1962", "10.02.1962" or "10021962" -> "1962-02-10"; null if not a real date. */
export function parseDisplayDate(text: string): string | null {
  const trimmed = text.trim();
  const match =
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const [day, month, year] = match.slice(1).map(Number) as [number, number, number];
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  return isIsoDate(iso) ? iso : null;
}

/** Adds the slash after the day and the month as digits are typed ("10" -> "10/"). */
export function addDateSlashes(previous: string, next: string): string {
  const isGrowing = next.length > previous.length;
  return isGrowing && /^(\d{2}|\d{2}\/\d{2})$/.test(next) ? `${next}/` : next;
}
