/**
 * Calendar helpers. Roster dates are plain YYYY-MM-DD (no time zone), so they are built
 * from local year/month/day: `new Date("2026-12-04")` would be UTC midnight and can show
 * the day before west of Greenwich.
 */

const pad = (n: number) => String(n).padStart(2, "0");

export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseIsoDate(iso: string): Date {
  const [year = 1970, month = 1, day = 1] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export { isIsoDate } from "@/shared/lib/dateInput";

export function isIsoMonth(text: string | null | undefined): text is string {
  return Boolean(text && /^\d{4}-(0[1-9]|1[0-2])$/.test(text));
}

export const getToday = () => toIsoDate(new Date());

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** month: YYYY-MM */
export function addMonths(month: string, months: number): string {
  const date = parseIsoDate(`${month}-01`);
  date.setMonth(date.getMonth() + months);
  return toIsoDate(date).slice(0, 7);
}

/** Weeks (Monday first) covering the month; days of other months included, to fill the rows. */
export function getMonthWeeks(month: string): string[][] {
  const first = parseIsoDate(`${month}-01`);
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  // ISO dates sort as text, so `<=` compares them as dates.
  for (
    let monday = addDays(`${month}-01`, -((first.getDay() + 6) % 7));
    monday <= last;
    monday = addDays(monday, 7)
  ) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(monday, index)));
  }
  return weeks;
}

/** Mon … Sun in the user's language. */
export const WEEKDAYS = Array.from({ length: 7 }, (_, index) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(new Date(2024, 0, 1 + index)),
);

export const formatMonth = (month: string) =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(parseIsoDate(`${month}-01`));

export const formatLongDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parseIsoDate(iso));

export const formatShortDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(
    parseIsoDate(iso),
  );

/** "14:30" -> "2:30 pm" (or "14:30", by the user's locale). */
export function formatTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
    new Date(2000, 0, 1, hours, minutes),
  );
}

/** The end time, "HH:MM"; past midnight it just runs on (24:15 is not expected from a 5-480 minute hearing). */
export function getEndTime(start: string, durationMinutes: number): string {
  const [hours = 0, minutes = 0] = start.split(":").map(Number);
  const total = hours * 60 + minutes + durationMinutes;
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

/** 45 -> "45 min", 90 -> "1 h 30 min", 120 -> "2 h". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}
