import { useId, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

/** Classes for the control inside an M3 filled text field (input, textarea or select). */
export const filledControlStyles =
  "peer w-full min-h-14 bg-transparent px-4 pt-6 pb-2 text-body-large text-on-surface outline-none " +
  "placeholder:text-transparent focus:placeholder:text-on-surface-variant read-only:cursor-default " +
  "disabled:cursor-not-allowed";

type FieldShellProps = {
  label: string;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  className?: string;
  isRequired?: boolean | undefined;
  isDisabled?: boolean | undefined;
  /** Selects always show a value, so their label never sits inside the field. */
  isLabelFloating?: boolean;
  trailing?: ReactNode;
  children: (ids: { id: string; describedBy: string | undefined }) => ReactNode;
};

/**
 * M3 filled text field: the label sits inside the field and floats up on focus or
 * once there is a value; a bottom active indicator thickens and turns primary on
 * focus, and error on invalid. Supporting and error text below are linked with
 * aria-describedby. The control must use `filledControlStyles` (it is the `peer`).
 */
export function FieldShell({
  label,
  supportingText,
  error,
  className,
  isRequired,
  isDisabled,
  isLabelFloating = false,
  trailing,
  children,
}: FieldShellProps) {
  const id = useId();
  const supportingId = supportingText ? `${id}-supporting` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [supportingId, errorId].filter(Boolean).join(" ") || undefined;
  const floated = "-translate-y-2.5 scale-75";
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div
        className={cn(
          "group/field relative flex rounded-t-extra-small bg-surface-container-highest",
          isDisabled && "opacity-40",
        )}
      >
        {children({ id, describedBy })}
        <label
          htmlFor={id}
          className={cn(
            "pointer-events-none absolute top-4 left-4 max-w-[calc(100%-2rem)] origin-top-left truncate",
            "text-body-large text-on-surface-variant transition-transform duration-150 ease-standard motion-reduce:transition-none",
            "group-has-[[aria-invalid=true]]/field:text-error peer-focus:text-primary",
            isLabelFloating
              ? floated
              : "peer-focus:-translate-y-2.5 peer-focus:scale-75 peer-[:not(:placeholder-shown)]:-translate-y-2.5 peer-[:not(:placeholder-shown)]:scale-75",
          )}
        >
          {label}
          {isRequired ? <span aria-hidden="true"> *</span> : null}
        </label>
        {trailing}
        {/* Hover state layer, then the resting and focused active indicators. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-t-extra-small bg-on-surface opacity-0 transition-opacity duration-150 group-hover/field:opacity-8 motion-reduce:transition-none"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-on-surface-variant group-has-[[aria-invalid=true]]/field:bg-error"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 scale-x-0 bg-primary transition-transform duration-150 ease-standard group-focus-within/field:scale-x-100 group-has-[[aria-invalid=true]]/field:bg-error motion-reduce:transition-none"
        />
      </div>
      {supportingText ? (
        <p id={supportingId} className="px-4 text-body-small text-on-surface-variant">
          {supportingText}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="px-4 text-body-small text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
