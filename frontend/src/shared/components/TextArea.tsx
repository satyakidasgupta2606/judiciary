import type { ReactNode, TextareaHTMLAttributes } from "react";
import { cn } from "@/shared/lib/cn";
import { FieldShell, filledControlStyles } from "./FieldShell";

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  className?: string;
};

/** M3 filled text field (multi-line). */
export function TextArea({ label, supportingText, error, className, placeholder, ...props }: TextAreaProps) {
  return (
    <FieldShell
      label={label}
      supportingText={supportingText}
      error={error}
      isRequired={props.required}
      isDisabled={props.disabled}
      {...(className ? { className } : {})}
    >
      {({ id, describedBy }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          placeholder={placeholder ?? " "}
          // The text box starts below the label (margin, not padding), so scrolled text never
          // runs under the label; the field's background still fills the whole area.
          className={cn(filledControlStyles, "mt-6 min-h-22 resize-y scroll-pt-0 pt-0")}
          {...props}
        />
      )}
    </FieldShell>
  );
}
