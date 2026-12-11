import { useRef, type ChangeEvent } from "react";
import { addDateSlashes, isIsoDate, parseDisplayDate, toDisplayDate } from "@/shared/lib/dateInput";
import { FieldShell, filledControlStyles } from "./FieldShell";
import { IconButton } from "./IconButton";

type DateFieldProps = {
  label: string;
  /** YYYY-MM-DD, "" when empty, or the text as typed while it isn't a date yet. */
  value: string;
  onChange: (value: string) => void;
  supportingText?: string;
  error?: string | null | undefined;
  /** Marked invalid without a message here (e.g. when the message is shown for the whole row). */
  isInvalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  /** YYYY-MM-DD: the earliest date the calendar offers. */
  min?: string | undefined;
  title?: string | undefined;
  className?: string;
};

/**
 * M3 date field shown as dd/mm/yyyy whatever the browser's language (a native date input
 * shows the browser's own format, e.g. mm/dd/yyyy). Type the date, or pick it from the
 * browser's calendar with the button.
 */
export function DateField({
  label,
  value,
  onChange,
  supportingText,
  error,
  isInvalid = false,
  required,
  disabled,
  min,
  title,
  className,
}: DateFieldProps) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const text = toDisplayDate(value);

  function handleType(event: ChangeEvent<HTMLInputElement>) {
    // Typing the "/" that was just added for you must not double it.
    const cleaned = event.target.value.replace(/[^\d/.-]/g, "").replace(/\/{2,}/g, "/");
    const typed = addDateSlashes(text, cleaned.slice(0, 10));
    onChange(typed.trim() === "" ? "" : (parseDisplayDate(typed) ?? typed));
  }

  function openPicker() {
    const picker = pickerRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus(); // browsers without showPicker(): the date input itself takes over
    }
  }

  return (
    <FieldShell
      label={label}
      supportingText={supportingText}
      error={error}
      isRequired={required}
      isDisabled={disabled}
      isLabelFloating
      {...(className ? { className } : {})}
      trailing={
        <div className="relative flex shrink-0 items-center pr-1">
          {/* The browser's calendar: invisible, under the button so the calendar opens beside it. */}
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute right-2 bottom-2 size-px opacity-0"
            value={isIsoDate(value) ? value : ""}
            min={min}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
          <IconButton
            icon="calendarMonth"
            label={`Pick the ${label} from a calendar`}
            disabledReason={disabled ? (title ?? "Can't be changed") : null}
            onClick={openPicker}
          />
        </div>
      }
    >
      {({ id, describedBy }) => (
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={error || isInvalid ? true : undefined}
          placeholder="dd/mm/yyyy"
          className={filledControlStyles}
          value={text}
          required={required}
          disabled={disabled}
          title={title}
          onChange={handleType}
        />
      )}
    </FieldShell>
  );
}
