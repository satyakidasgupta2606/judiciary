import { isIsoDate } from "@/shared/lib/dateInput";

/** Whole years from `born` (YYYY-MM-DD) to today; null if it isn't a date. */
export function ageFrom(born: string): number | null {
  if (!isIsoDate(born)) return null;
  const [year, month, day] = born.split("-").map(Number) as [number, number, number];
  const today = new Date();
  const hasHadBirthday =
    today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (hasHadBirthday ? 0 : 1);
}
