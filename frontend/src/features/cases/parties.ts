import type { components } from "@/shared/api/schema";
import { ageFrom } from "@/features/witnesses/age";

export type CaseParty = components["schemas"]["CaseParty"];

/** One party as the form holds it (every field text). */
export type PartyRow = {
  name: string;
  dateOfBirth: string;
  age: string;
  parentage: string;
  address: string;
  policeStation: string;
  district: string;
  state: string;
  pin: string;
  email: string;
};

export const EMPTY_PARTY: PartyRow = {
  name: "",
  dateOfBirth: "",
  age: "",
  parentage: "",
  address: "",
  policeStation: "",
  district: "",
  state: "",
  pin: "",
  email: "",
};

const PIN_PATTERN = /^[1-9]\d{5}$/;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const isBlankParty = (row: PartyRow) => Object.values(row).every((value) => !value.trim());

/** What is wrong with a row the user started filling in (null: fine). */
export function checkParty(row: PartyRow): string | null {
  if (!row.name.trim()) return "Enter the name, or remove this row.";
  if (row.pin.trim() && !PIN_PATTERN.test(row.pin.trim()))
    return "PIN Code must be 6 digits, not starting with 0.";
  if (row.email.trim() && !EMAIL_PATTERN.test(row.email.trim())) return "Enter a valid Email ID.";
  const age = row.age.trim();
  if (age && !(Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= 130))
    return "Age must be whole years, 0 to 130.";
  return null;
}

export function toCaseParty(row: PartyRow): CaseParty {
  const computed = ageFrom(row.dateOfBirth);
  const typed = row.age.trim() === "" ? null : Number(row.age);
  return {
    name: row.name.trim(),
    date_of_birth: row.dateOfBirth,
    age: computed ?? typed,
    parentage: row.parentage.trim(),
    address: row.address.trim(),
    police_station: row.policeStation.trim(),
    district: row.district.trim(),
    state: row.state,
    pin: row.pin.trim(),
    email: row.email.trim(),
  };
}
