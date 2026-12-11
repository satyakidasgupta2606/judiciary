import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { Icon } from "./Icon";

export type MultiSelectOption = { value: string; label: string };

type MultiSelectFieldProps = {
  label: string;
  options: MultiSelectOption[];
  /** Selected values; reported back in the order of `options`. */
  selected: string[];
  onChange: (values: string[]) => void;
  supportingText?: ReactNode;
  error?: string | null | undefined;
  placeholder?: string;
  required?: boolean;
  className?: string;
  /** Offer "Select all" at the top of the list (default true). */
  hasSelectAll?: boolean;
  /** Report values in the order they were picked, not the order of `options`. */
  isKeepingPickOrder?: boolean;
  /** Chosen values shown as inactive: greyed and struck through, still chosen. */
  inactive?: string[];
  /** Adds an active/inactive button to each chip. */
  onToggleInactive?: (value: string) => void;
  /** The one chosen value marked as lead (e.g. the presiding judge): highlighted, with a filled star. */
  lead?: string | null;
  /** Adds a star to each chip: makes that value the lead, or (on the lead) clears it. */
  onSetLead?: (value: string | null) => void;
  /** What the lead is called, for the star's label: "Make Surya Kant the Lead Judge". */
  leadLabel?: string;
};

const SELECT_ALL = "__select_all__";

/**
 * Multi-select dropdown (WAI-ARIA combobox with a multi-selectable listbox): selected
 * values show as removable chips; the list offers "Select all" and the values not yet
 * chosen, filtered by what is typed. Keys: ↓/↑ move, Enter picks, Esc closes,
 * Backspace in the empty box removes the last chip.
 */
export function MultiSelectField({
  label,
  options,
  selected,
  onChange,
  supportingText,
  error,
  placeholder = "Choose…",
  required = false,
  className,
  hasSelectAll = true,
  isKeepingPickOrder = false,
  inactive = [],
  onToggleInactive,
  lead = null,
  onSetLead,
  leadLabel = "lead",
}: MultiSelectFieldProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const supportingId = supportingText ? `${id}-supporting` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isQuietFocusRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const chosen = isKeepingPickOrder
    ? selected.flatMap((value) => options.filter((option) => option.value === value))
    : options.filter((option) => selected.includes(option.value));
  const remaining = options.filter(
    (option) =>
      !selected.includes(option.value) && option.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  // "Select all" leads the list while anything is left to choose and nothing is typed.
  const items: MultiSelectOption[] =
    hasSelectAll && remaining.length && !query.trim()
      ? [{ value: SELECT_ALL, label: "Select all" }, ...remaining]
      : remaining;
  const active = Math.min(activeIndex, Math.max(items.length - 1, 0));

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [isOpen]);

  const inOptionOrder = (values: string[]) =>
    isKeepingPickOrder
      ? values
      : options.map((option) => option.value).filter((value) => values.includes(value));

  const pick = (value: string) => {
    onChange(
      value === SELECT_ALL ? options.map((option) => option.value) : inOptionOrder([...selected, value]),
    );
    setQuery("");
    inputRef.current?.focus();
  };
  /** Keeps focus in the box (for the keyboard) without opening the list over the page. */
  const focusQuietly = () => {
    isQuietFocusRef.current = true;
    inputRef.current?.focus();
    isQuietFocusRef.current = false;
  };
  const remove = (value: string) => {
    onChange(selected.filter((item) => item !== value));
    focusQuietly();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!isOpen) setIsOpen(true);
        else setActiveIndex(Math.min(active + 1, items.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex(Math.max(active - 1, 0));
        break;
      case "Enter": {
        const item = items[active];
        if (isOpen && item) {
          event.preventDefault();
          pick(item.value);
        }
        break;
      }
      case "Escape":
        if (isOpen) {
          event.preventDefault();
          setIsOpen(false);
        }
        break;
      case "Backspace": {
        const last = chosen.at(-1);
        if (!query && last) remove(last.value);
        break;
      }
      case "Tab":
        setIsOpen(false);
        break;
    }
  };

  const activeId = isOpen && items[active] ? `${id}-option-${active}` : undefined;

  return (
    <div ref={rootRef} className={cn("relative flex min-w-0 flex-col gap-1", className)}>
      <div className="relative">
        {/* M3 filled field, like SelectField: the label rests inside and floats up on focus or once chosen. */}
        <div
          className="group/field relative flex min-h-14 cursor-text items-center rounded-t-extra-small bg-surface-container-highest pr-1"
          onClick={() => {
            inputRef.current?.focus();
            setIsOpen(true);
          }}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pt-6 pb-2 pl-4">
            {chosen.map((option) => {
              const isInactive = inactive.includes(option.value);
              const isLead = option.value === lead;
              return (
                <span
                  key={option.value}
                  className={cn(
                    "relative z-1 inline-flex h-8 items-center gap-0.5 rounded-small pr-1 pl-3 text-label-large",
                    isInactive
                      ? "border border-outline bg-transparent text-on-surface-variant"
                      : isLead
                        ? "bg-primary text-on-primary"
                        : "bg-secondary-container text-on-secondary-container",
                  )}
                >
                  {onSetLead ? (
                    <button
                      type="button"
                      aria-pressed={isLead}
                      aria-label={
                        isLead
                          ? `${option.label} is the ${leadLabel}`
                          : `Make ${option.label} the ${leadLabel}`
                      }
                      title={isLead ? `${leadLabel}: click to unmark` : `Make ${leadLabel}`}
                      className="-ml-2 grid size-6 place-items-center rounded-full hover:bg-current/12 focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSetLead(isLead ? null : option.value);
                      }}
                    >
                      <Icon name={isLead ? "starFill" : "star"} className="size-4" />
                    </button>
                  ) : null}
                  <span className={cn("mr-1", isInactive && "line-through")}>{option.label}</span>
                  {isInactive ? <span className="sr-only"> (inactive)</span> : null}
                  {onToggleInactive ? (
                    <button
                      type="button"
                      aria-label={
                        isInactive ? `Mark ${option.label} active again` : `Mark ${option.label} inactive`
                      }
                      title={isInactive ? "Mark active again" : "Mark inactive on this case"}
                      className="grid size-6 place-items-center rounded-full hover:bg-on-secondary-container/12 focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleInactive(option.value);
                      }}
                    >
                      <Icon name={isInactive ? "howToReg" : "personOff"} className="size-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Remove ${option.label}`}
                    title="Remove"
                    className="grid size-6 place-items-center rounded-full hover:bg-on-secondary-container/12 focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={(event) => {
                      event.stopPropagation();
                      remove(option.value);
                    }}
                  >
                    <Icon name="close" className="size-4" />
                  </button>
                </span>
              );
            })}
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
              value={query}
              placeholder={chosen.length ? "" : placeholder}
              className="h-6 min-w-24 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-transparent focus:placeholder:text-on-surface-variant"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
                setIsOpen(true);
              }}
              onFocus={() => {
                if (!isQuietFocusRef.current) setIsOpen(true);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          <label
            id={labelId}
            htmlFor={inputId}
            className={cn(
              "pointer-events-none absolute top-4 left-4 max-w-[calc(100%-6rem)] origin-top-left truncate",
              "text-body-large text-on-surface-variant transition-transform duration-150 ease-standard motion-reduce:transition-none",
              "group-focus-within/field:text-primary group-has-[[aria-invalid=true]]/field:text-error",
              chosen.length
                ? "-translate-y-2.5 scale-75"
                : "group-focus-within/field:-translate-y-2.5 group-focus-within/field:scale-75",
            )}
          >
            {label}
            {required ? <span aria-hidden="true"> *</span> : null}
          </label>
          {chosen.length ? (
            <button
              type="button"
              aria-label="Clear all"
              className="relative z-1 grid size-10 shrink-0 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/8 focus-visible:outline-2 focus-visible:outline-primary"
              onClick={(event) => {
                event.stopPropagation();
                onChange([]);
                focusQuietly();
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
              setIsOpen(!isOpen);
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
        <ul
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-labelledby={labelId}
          hidden={!isOpen}
          className="absolute inset-x-0 top-full z-app-bar mt-1 max-h-72 overflow-y-auto rounded-extra-small bg-surface-container py-2 shadow-elevation-2"
        >
          {items.map((item, index) => (
            <li
              key={item.value}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={false}
              className={cn(
                "flex h-12 cursor-pointer items-center px-4 text-body-large text-on-surface",
                index === active && "bg-on-surface/8",
                item.value === SELECT_ALL && "border-b border-outline-variant",
              )}
              onMouseDown={(event) => event.preventDefault()} // keep focus in the box
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => pick(item.value)}
            >
              {item.label}
            </li>
          ))}
          {!items.length ? (
            <li role="presentation" className="px-4 py-3 text-body-medium text-on-surface-variant">
              {query.trim() ? `Nothing matches “${query.trim()}”.` : "Everything is selected."}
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
