import { DATE_FORMAT_ERROR, isDateValueValid } from "@/shared/lib/dateInput";

/** The same checks as the API (backend schemas/judges.py), so mistakes show before saving. */
export const JUDGE_LIMITS = { nameMaxChars: 200, aboutMaxChars: 5000, emailMaxChars: 254 };
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Each YYYY-MM-DD, "" or (half typed) text: see shared/lib/dateInput.ts. */
export type JudgeDates = { birth: string; appointment: string; retirement: string };
export type JudgeFieldErrors = Partial<Record<"name" | "email" | keyof JudgeDates, string>>;

/** Dates compare as YYYY-MM-DD text: birth < appointment <= retirement, when given. */
export function checkJudge(name: string, dates: JudgeDates, email = ""): JudgeFieldErrors {
  const errors: JudgeFieldErrors = {};
  const { birth, appointment, retirement } = dates;
  if (!name) errors.name = "Name is required.";
  if (email && !EMAIL_PATTERN.test(email)) errors.email = "Email must look like name@example.com.";
  for (const key of ["birth", "appointment", "retirement"] as const) {
    if (!isDateValueValid(dates[key])) errors[key] = DATE_FORMAT_ERROR;
  }
  if (Object.keys(errors).some((key) => key !== "name" && key !== "email")) return errors;
  if (birth && appointment && appointment <= birth) errors.appointment = "Must be after the Date of Birth.";
  if (birth && retirement && retirement <= birth) errors.retirement = "Must be after the Date of Birth.";
  else if (appointment && retirement && retirement < appointment) {
    errors.retirement = "Can't be before the Date of Appointment.";
  }
  return errors;
}
