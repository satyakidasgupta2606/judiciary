import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/shared/components/Icon";

export type ModelOption = { id: string; label: string };

/** "Ask with  Gemini 3.7 Flash ▾": a small button in a message box that opens the list of models. */
export function ModelMenu({
  label,
  models,
  value,
  onChange,
  isDisabled = false,
}: {
  label: string;
  models: ModelOption[];
  value: string;
  onChange: (id: string) => void;
  isDisabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [isOpen]);
  const current = models.find((model) => model.id === value);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={`${label}: ${current?.label ?? "no model"}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        disabled={isDisabled || !models.length}
        className="flex h-9 items-center gap-1 rounded-full px-3 text-label-large text-on-surface-variant hover:bg-on-surface/8 disabled:opacity-40"
        onClick={() => setIsOpen((open) => !open)}
      >
        <span className="text-label-medium">{label}</span>
        <span className="max-w-40 truncate text-on-surface">{current?.label ?? "—"}</span>
        <Icon name="keyboardArrowDown" className="size-4" />
      </button>
      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className="shadow-lg absolute right-0 bottom-full z-20 mb-2 flex max-h-80 min-w-64 flex-col overflow-y-auto rounded-medium bg-surface-container py-2 ring-1 ring-outline-variant"
        >
          {models.map((model) => (
            <button
              key={model.id}
              type="button"
              role="menuitemradio"
              aria-checked={model.id === value}
              className="state-layer flex min-h-10 w-full items-center gap-3 px-3 text-left text-body-large text-on-surface"
              onClick={() => {
                onChange(model.id);
                setIsOpen(false);
              }}
            >
              <span className="flex-1">{model.label}</span>
              {model.id === value ? (
                <Icon name="check" className="size-5 text-primary" />
              ) : (
                <span className="size-5" />
              )}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
