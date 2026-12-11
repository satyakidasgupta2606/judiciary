import { MultiSelectField } from "@/shared/components/MultiSelectField";
import { cn } from "@/shared/lib/cn";

export type FiledBy = { side: "petitioner" | "respondent"; names: string[] } | null;

type FiledByFieldsProps = {
  petitioners: string[];
  respondents: string[];
  value: FiledBy;
  onChange: (value: FiledBy) => void;
};

/** Who filed a writ petition or affidavit: names from one side only. Choosing a petitioner
 *  disables the respondents (and the other way round) until that side is cleared. */
export function FiledByFields({ petitioners, respondents, value, onChange }: FiledByFieldsProps) {
  const sides = [
    {
      side: "petitioner" as const,
      label: "Filed by petitioner(s)",
      options: petitioners,
      other: "respondents",
    },
    {
      side: "respondent" as const,
      label: "Filed by respondent(s)",
      options: respondents,
      other: "petitioners",
    },
  ];
  return (
    <div className="grid gap-3 medium:grid-cols-2">
      {sides.map(({ side, label, options, other }) => {
        const isOtherSide = value !== null && value.side !== side;
        return (
          // A disabled fieldset switches off every control inside it.
          <fieldset key={side} disabled={isOtherSide} className={cn("min-w-0", isOtherSide && "opacity-38")}>
            <MultiSelectField
              label={label}
              options={options.map((name) => ({ value: name, label: name }))}
              selected={value?.side === side ? value.names : []}
              onChange={(names) => onChange(names.length ? { side, names } : null)}
              hasSelectAll={false}
              placeholder={options.length ? "Choose…" : "None on this case"}
              supportingText={
                isOtherSide
                  ? `Clear the ${other} to choose ${side}s: a document is filed by one side.`
                  : options.length
                    ? undefined
                    : `Add ${side}s to the case (Cases) to choose them here.`
              }
            />
          </fieldset>
        );
      })}
    </div>
  );
}
