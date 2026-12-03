/** The same checks as the API (backend config.py), so mistakes show before saving. */
export const ADVOCATE_LIMITS = {
  nameMaxChars: 200,
  aorCodeMaxChars: 20,
  emailMaxChars: 254,
  addressMaxChars: 500,
};

const MOBILE = /^(\+91[ -]?)?[6-9]\d{9}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PIN = /^[1-9]\d{5}$/;

export type AdvocateFieldErrors = Partial<Record<"name" | "mobile" | "email" | "pin", string>>;

export function checkAdvocate(fields: { name: string; mobile: string; email: string; pin: string }) {
  const errors: AdvocateFieldErrors = {};
  if (!fields.name) errors.name = "Name is required.";
  if (fields.mobile && !MOBILE.test(fields.mobile))
    errors.mobile = "10 digits starting 6–9, e.g. 98765 43210.";
  if (fields.email && !EMAIL.test(fields.email)) errors.email = "Like name@example.com.";
  if (fields.pin && !PIN.test(fields.pin)) errors.pin = "6 digits, not starting with 0.";
  return errors;
}
