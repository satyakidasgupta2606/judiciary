import type { ReactNode, SelectHTMLAttributes } from "react";
import { cn } from "@/shared/lib/cn";
import { FieldShell, filledControlStyles } from "./FieldShell";
import { Icon } from "./Icon";

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  className?: string;
};

export function SelectField({
  label,
  supportingText,
  error,
  className,
  children,
  ...props
}: SelectFieldProps) {
  return (
    <FieldShell
      label={label}
      supportingText={supportingText}
      error={error}
      isLabelFloating
      isRequired={props.required}
      isDisabled={props.disabled}
      trailing={
        <Icon
          name="arrowDropDown"
          className="pointer-events-none absolute top-1/2 right-3 size-6 -translate-y-1/2 text-on-surface-variant"
        />
      }
      {...(className ? { className } : {})}
    >
      {({ id, describedBy }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className={cn(
            filledControlStyles,
            "cursor-pointer appearance-none pr-12 [&>option]:bg-surface-container [&>option]:text-on-surface",
          )}
          {...props}
        >
          {children}
        </select>
      )}
    </FieldShell>
  );
}
