import type { ChangeEvent } from "react";
import { useStates } from "@/features/states/hooks";
import { ageFrom } from "@/features/witnesses/age";
import { Button } from "@/shared/components/Button";
import { IconButton } from "@/shared/components/IconButton";
import { cn } from "@/shared/lib/cn";
import { EMPTY_PARTY, type PartyRow } from "../parties";

const MAX_PARTIES = 50;

const CELL_INPUT =
  "h-10 w-full min-w-0 rounded-extra-small border border-outline-variant bg-surface-container-highest px-2 text-body-medium text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-2 focus:outline-primary disabled:opacity-60";

type Column = {
  key: keyof PartyRow;
  label: string;
  width: string;
  type?: "date" | "number" | "email" | "state";
  maxLength?: number;
  isRequired?: boolean;
};

const COLUMNS: Column[] = [
  { key: "name", label: "Name", width: "min-w-44", maxLength: 200, isRequired: true },
  { key: "dateOfBirth", label: "Date of Birth", width: "min-w-36", type: "date" },
  { key: "age", label: "Age", width: "w-20", type: "number" },
  { key: "parentage", label: "Parentage/Designation", width: "min-w-48", maxLength: 200 },
  { key: "address", label: "Address", width: "min-w-56", maxLength: 500 },
  { key: "policeStation", label: "Police Station", width: "min-w-36", maxLength: 200 },
  { key: "district", label: "District", width: "min-w-32", maxLength: 200 },
  { key: "state", label: "State", width: "min-w-40", type: "state" },
  { key: "pin", label: "PIN Code", width: "w-28", maxLength: 6 },
  { key: "email", label: "Email ID", width: "min-w-52", type: "email", maxLength: 254 },
];

/**
 * The petitioners (or respondents) as a table, one party per row, with the details the Memo of
 * Parties needs: Name, Date of Birth, Age, Parentage/Designation, Address, Police Station,
 * District, State, PIN Code and Email ID. Only the name is required. Scrolls sideways when narrow.
 */
export function PartyDetailsField({
  side,
  rows,
  onChange,
  errors,
}: {
  side: "Petitioner" | "Respondent";
  rows: PartyRow[];
  onChange: (rows: PartyRow[]) => void;
  errors: (string | null)[];
}) {
  const states = useStates();
  const stateNames = (states.data ?? []).map((state) => state.name);
  const set =
    (index: number, key: keyof PartyRow) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      onChange(rows.map((row, at) => (at === index ? { ...row, [key]: event.target.value } : row)));
  const problems = errors.flatMap((error, index) => (error ? [`${side} No. ${index + 1}: ${error}`] : []));

  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-title-small">{side}s</h4>
      <div className="overflow-x-auto rounded-medium border border-outline-variant">
        <table className="w-full border-collapse text-left text-body-medium">
          <caption className="sr-only">{side}s and their details</caption>
          <thead>
            <tr className="border-b border-outline-variant bg-surface-container text-label-large text-on-surface-variant">
              <th scope="col" className="px-2 py-2">
                No.
              </th>
              {COLUMNS.map((column) => (
                <th key={column.key} scope="col" className={cn("px-2 py-2 whitespace-nowrap", column.width)}>
                  {column.label}
                  {column.isRequired ? <span aria-hidden="true"> *</span> : null}
                </th>
              ))}
              <th scope="col" className="px-2 py-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const number = `${side} No. ${index + 1}`;
              const computedAge = ageFrom(row.dateOfBirth);
              return (
                <tr
                  key={index}
                  aria-label={number}
                  className="border-b border-outline-variant align-middle last:border-b-0"
                >
                  <th scope="row" className="px-2 py-1 font-normal whitespace-nowrap text-on-surface-variant">
                    {index + 1}
                  </th>
                  {COLUMNS.map((column) => {
                    const label = `${column.label} (${number})`;
                    if (column.type === "state")
                      return (
                        <td key={column.key} className="px-1 py-1">
                          <select
                            aria-label={label}
                            className={CELL_INPUT}
                            value={row.state}
                            onChange={set(index, "state")}
                          >
                            <option value="">Choose…</option>
                            {stateNames.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    const isAgeFromBirth = column.key === "age" && computedAge !== null;
                    return (
                      <td key={column.key} className="px-1 py-1">
                        <input
                          aria-label={label}
                          aria-invalid={column.isRequired && errors.at(index) ? true : undefined}
                          className={cn(CELL_INPUT, column.isRequired && errors.at(index) && "border-error")}
                          type={
                            column.type === "date"
                              ? "date"
                              : column.type === "number"
                                ? "number"
                                : column.type === "email"
                                  ? "email"
                                  : "text"
                          }
                          inputMode={column.key === "pin" ? "numeric" : undefined}
                          min={column.type === "number" ? 0 : undefined}
                          max={
                            column.type === "number"
                              ? 130
                              : column.type === "date"
                                ? new Date().toISOString().slice(0, 10)
                                : undefined
                          }
                          maxLength={column.maxLength}
                          required={column.isRequired}
                          title={isAgeFromBirth ? "From the Date of Birth" : undefined}
                          disabled={isAgeFromBirth}
                          value={isAgeFromBirth ? String(computedAge) : row[column.key]}
                          onChange={set(index, column.key)}
                        />
                      </td>
                    );
                  })}
                  <td className="px-1 py-1">
                    <IconButton
                      icon="delete"
                      label={`Remove ${number}`}
                      disabled={rows.length === 1}
                      onClick={() => onChange(rows.filter((_, at) => at !== index))}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {problems.length ? (
        <ul role="alert" className="text-body-small text-error">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      <Button
        variant="outlined"
        icon="add"
        className="self-start"
        disabled={rows.length >= MAX_PARTIES}
        onClick={() => onChange([...rows, { ...EMPTY_PARTY }])}
      >
        Add {side.toLowerCase()}
      </Button>
    </div>
  );
}
