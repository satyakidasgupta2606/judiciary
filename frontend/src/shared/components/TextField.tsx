import type { InputHTMLAttributes, ReactNode } from "react";
import { FieldShell, filledControlStyles } from "./FieldShell";

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  className?: string;
};

/** M3 filled text field (single line). */
export function TextField({
  label,
  supportingText,
  error,
  className,
  placeholder,
  ...props
}: TextFieldProps) {
  return (
    <FieldShell
      label={label}
      supportingText={supportingText}
      error={error}
      isRequired={props.required}
      isDisabled={props.disabled}
      // Date inputs always show their own "dd/mm/yyyy" hint, so the label stays floated.
      isLabelFloating={props.type === "date"}
      {...(className ? { className } : {})}
    >
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          // A placeholder is needed for the floating label (:placeholder-shown); it shows only on focus.
          placeholder={placeholder ?? " "}
          className={filledControlStyles}
          {...props}
        />
      )}
    </FieldShell>
  );
}
