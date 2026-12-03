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
  className?: string;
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
  className,
}: MultiSelectFieldProps) {
  const id = useId();
  const listId = `${id}-list`;
  const labelId = `${id}-label`;
  const supportingId = supportingText ? `${id}-supporting` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const chosen = options.filter((option) => selected.includes(option.value));
  const remaining = options.filter(
    (option) =>
      !selected.includes(option.value) && option.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  // "Select all" leads the list while anything is left to choose and nothing is typed.
  const items: MultiSelectOption[] =
    remaining.length && !query.trim()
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
    options.map((option) => option.value).filter((value) => values.includes(value));

  const pick = (value: string) => {
    onChange(
      value === SELECT_ALL ? options.map((option) => option.value) : inOptionOrder([...selected, value]),
    );
    setQuery("");
    inputRef.current?.focus();
  };
  const remove = (value: string) => {
    onChange(selected.filter((item) => item !== value));
    inputRef.current?.focus();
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
      <span id={labelId} className="text-body-medium text-on-surface-variant">
        {label}
      </span>
      <div className="relative">
        <div
          className="group/field relative flex min-h-14 cursor-text items-center gap-2 rounded-t-extra-small bg-surface-container-highest py-2 pr-2 pl-3"
          onClick={() => {
            inputRef.current?.focus();
            setIsOpen(true);
          }}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {chosen.map((option) => (
              <span
                key={option.value}
                className="inline-flex h-8 items-center gap-1 rounded-small bg-secondary-container pr-1 pl-3 text-label-large text-on-secondary-container"
              >
                {option.label}
                <button
                  type="button"
                  aria-label={`Remove ${option.label}`}
                  className="grid size-6 place-items-center rounded-full hover:bg-on-secondary-container/12 focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={(event) => {
                    event.stopPropagation();
                    remove(option.value);
                  }}
                >
                  <Icon name="close" className="size-4" />
                </button>
              </span>
            ))}
            <input
              ref={inputRef}
              role="combobox"
              aria-labelledby={labelId}
              aria-expanded={isOpen}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              aria-describedby={[supportingId, errorId].filter(Boolean).join(" ") || undefined}
              aria-invalid={error ? true : undefined}
              value={query}
              placeholder={chosen.length ? "" : placeholder}
              className="h-8 min-w-24 flex-1 bg-transparent text-body-large text-on-surface outline-none placeholder:text-on-surface-variant"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
                setIsOpen(true);
              }}
              onFocus={() => setIsOpen(true)}
              onKeyDown={onKeyDown}
            />
          </div>
          {chosen.length ? (
            <button
              type="button"
              aria-label="Clear all"
              className="grid size-8 shrink-0 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/8 focus-visible:outline-2 focus-visible:outline-primary"
              onClick={(event) => {
                event.stopPropagation();
                onChange([]);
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
            className="grid size-8 shrink-0 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/8"
            onClick={(event) => {
              event.stopPropagation();
              setIsOpen(!isOpen);
              inputRef.current?.focus();
            }}
          >
            <Icon
              name="keyboardArrowDown"
              className={cn(
                "size-6 transition-transform motion-reduce:transition-none",
                isOpen && "rotate-180",
              )}
            />
          </button>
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
        <p id={supportingId} className="text-body-small text-on-surface-variant">
          {supportingText}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-body-small text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
