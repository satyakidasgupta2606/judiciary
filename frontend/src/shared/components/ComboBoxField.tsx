import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { CircularProgress } from "./CircularProgress";
import { Icon } from "./Icon";

export type ComboBoxOption = { value: string; label: string; description?: string };

type ComboBoxFieldProps = {
  label: string;
  /** What is typed: the parent searches with it (e.g. on the server) and passes `options`. */
  query: string;
  onQueryChange: (query: string) => void;
  options: ComboBoxOption[];
  /** The chosen option's label, or null when nothing is chosen. */
  selectedLabel: string | null;
  onSelect: (value: string) => void;
  /** Absent: no clear (×) button. */
  onClear?: (() => void) | undefined;
  isLoading?: boolean;
  /** Shown under the list, e.g. "Keep typing to narrow the list". */
  footer?: string | undefined;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  required?: boolean;
  placeholder?: string;
  className?: string;
  /** `bar`: a compact rounded box for the top app bar, its label for screen readers only. */
  variant?: "filled" | "bar";
  /** Shown in the open list while nothing is typed and there is nothing to choose. */
  emptyText?: string;
};

/**
 * Searchable single-choice dropdown (WAI-ARIA combobox with a listbox). Typing searches;
 * the chosen value shows in the box until you type again. Keys: ↓/↑ move, Enter picks,
 * Esc closes and puts the chosen value back.
 */
export function ComboBoxField({
  label,
  query,
  onQueryChange,
  options,
  selectedLabel,
  onSelect,
  onClear,
  isLoading = false,
  footer,
  supportingText,
  error,
  required,
  placeholder = "Search…",
  className,
  variant = "filled",
  emptyText = "Nothing to choose yet.",
}: ComboBoxFieldProps) {
  const isBar = variant === "bar";
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const supportingId = supportingText ? `${id}-supporting` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = Math.min(activeIndex, Math.max(options.length - 1, 0));

  const close = () => {
    setIsOpen(false);
    onQueryChange("");
  };

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        onQueryChange("");
      }
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [isOpen, onQueryChange]);

  const pick = (value: string) => {
    onSelect(value);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!isOpen) setIsOpen(true);
        else setActiveIndex(Math.min(active + 1, options.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex(Math.max(active - 1, 0));
        break;
      case "Enter": {
        const option = options[active];
        if (isOpen && option) {
          event.preventDefault();
          pick(option.value);
        }
        break;
      }
      case "Escape":
        if (isOpen) {
          event.preventDefault();
          close();
        }
        break;
      case "Tab":
        close();
        break;
    }
  };

  const activeId = isOpen && options[active] ? `${id}-option-${active}` : undefined;
  // While the list is open the box holds the search; otherwise the chosen value.
  const shown = isOpen ? query : (selectedLabel ?? "");

  return (
    <div ref={rootRef} className={cn("relative flex min-w-0 flex-col gap-1", className)}>
      <div className="relative">
        {/* M3 filled field, like SelectField: the label rests inside and floats up on focus or once chosen. */}
        <div
          className={cn(
            "group/field relative flex cursor-text items-center pr-1",
            isBar
              ? "h-10 rounded-full border border-outline bg-surface focus-within:outline-2 focus-within:outline-primary"
              : "h-14 rounded-t-extra-small bg-surface-container-highest",
          )}
          onClick={() => {
            inputRef.current?.focus();
            setIsOpen(true);
          }}
        >
          <input
            ref={inputRef}
            id={inputId}
            role="combobox"
            aria-labelledby={labelId}
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            aria-describedby={[supportingId, errorId].filter(Boolean).join(" ") || undefined}
            aria-invalid={error ? true : undefined}
            aria-required={required || undefined}
            autoComplete="off"
            value={shown}
            placeholder={isOpen && selectedLabel ? selectedLabel : placeholder}
            className={cn(
              "h-full min-w-0 flex-1 truncate bg-transparent pl-4 text-on-surface outline-none",
              isBar
                ? "text-label-large placeholder:text-on-surface-variant"
                : "pt-6 pb-2 text-body-large placeholder:text-transparent focus:placeholder:text-on-surface-variant",
            )}
            onChange={(event) => {
              onQueryChange(event.target.value);
              setActiveIndex(0);
              setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            onKeyDown={onKeyDown}
          />
          <label
            id={labelId}
            htmlFor={inputId}
            className={cn(
              isBar && "sr-only",
              "pointer-events-none absolute top-4 left-4 max-w-[calc(100%-6rem)] origin-top-left truncate",
              "text-body-large text-on-surface-variant transition-transform duration-150 ease-standard motion-reduce:transition-none",
              "group-focus-within/field:text-primary group-has-[[aria-invalid=true]]/field:text-error",
              selectedLabel
                ? "-translate-y-2.5 scale-75"
                : "group-focus-within/field:-translate-y-2.5 group-focus-within/field:scale-75",
            )}
          >
            {label}
            {required ? <span aria-hidden="true"> *</span> : null}
          </label>
          {isLoading && isOpen ? <CircularProgress className="mr-2 size-5 shrink-0 text-primary" /> : null}
          {selectedLabel && onClear ? (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              className="relative z-1 grid size-10 shrink-0 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/8 focus-visible:outline-2 focus-visible:outline-primary"
              onClick={(event) => {
                event.stopPropagation();
                onClear();
                inputRef.current?.focus();
              }}
            >
              <Icon name="close" className="size-5" />
            </button>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            aria-label={isOpen ? "Close list" : "Open list"}
            className="relative z-1 grid size-10 shrink-0 place-items-center rounded-full text-on-surface-variant"
            onClick={(event) => {
              event.stopPropagation();
              if (isOpen) close();
              else setIsOpen(true);
              inputRef.current?.focus();
            }}
          >
            <Icon
              name="arrowDropDown"
              className={cn(
                "size-6 transition-transform motion-reduce:transition-none",
                isOpen && "rotate-180",
              )}
            />
          </button>
          {/* Hover state layer, then the resting and focused active indicators. */}
          <span
            hidden={isBar}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-t-extra-small bg-on-surface opacity-0 transition-opacity duration-150 group-hover/field:opacity-8 motion-reduce:transition-none"
          />
          <span
            hidden={isBar}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-on-surface-variant group-has-[[aria-invalid=true]]/field:bg-error"
          />
          <span
            hidden={isBar}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 scale-x-0 bg-primary transition-transform duration-150 ease-standard group-focus-within/field:scale-x-100 group-has-[[aria-invalid=true]]/field:bg-error motion-reduce:transition-none"
          />
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          hidden={!isOpen}
          className={cn(
            "absolute top-full z-app-bar mt-1 max-h-80 overflow-y-auto rounded-extra-small bg-surface-container py-2 shadow-elevation-2",
            isBar ? "right-0 w-96 max-w-[90vw]" : "inset-x-0",
          )}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={option.label === selectedLabel}
              className={cn(
                "flex min-h-12 cursor-pointer flex-col justify-center px-4 py-1.5",
                index === active && "bg-on-surface/8",
              )}
              onMouseDown={(event) => event.preventDefault()} // keep focus in the box
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => pick(option.value)}
            >
              <span className="text-body-large text-on-surface">{option.label}</span>
              {option.description ? (
                <span className="truncate text-body-small text-on-surface-variant">{option.description}</span>
              ) : null}
            </li>
          ))}
          {!options.length ? (
            <li role="presentation" className="px-4 py-3 text-body-medium text-on-surface-variant">
              {isLoading ? "Searching…" : query.trim() ? `Nothing matches “${query.trim()}”.` : emptyText}
            </li>
          ) : null}
          {footer && options.length ? (
            <li
              role="presentation"
              className="border-t border-outline-variant px-4 pt-2 text-body-small text-on-surface-variant"
            >
              {footer}
            </li>
          ) : null}
        </ul>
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
