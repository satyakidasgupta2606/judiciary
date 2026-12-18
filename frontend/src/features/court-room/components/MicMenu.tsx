import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";

export type MicOption = { value: string; label: string };

/**
 * A microphone button with a small ▾ beside it (like Claude's message box): the button starts
 * and stops dictation; the ▾ opens a menu to choose how to dictate and, for the browser's
 * dictation, the language.
 */
export function MicMenu({
  isListening,
  isBusy,
  disabledReason,
  onToggle,
  engines,
  engine,
  onEngine,
  languages,
  language,
  onLanguage,
}: {
  isListening: boolean;
  isBusy: boolean;
  disabledReason: string | null;
  onToggle: () => void;
  engines: MicOption[];
  engine: string;
  onEngine: (value: string) => void;
  /** Shown only when they apply (the browser's dictation); empty: none. */
  languages: MicOption[];
  language: string;
  onLanguage: (value: string) => void;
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

  const item = (option: MicOption, isChosen: boolean, choose: (value: string) => void) => (
    <button
      key={option.value}
      type="button"
      role="menuitemradio"
      aria-checked={isChosen}
      className="state-layer flex min-h-10 w-full items-center gap-3 px-3 text-left text-body-large text-on-surface"
      onClick={() => {
        choose(option.value);
        setIsOpen(false);
      }}
    >
      <span className="flex-1">{option.label}</span>
      {isChosen ? <Icon name="check" className="size-5 text-primary" /> : <span className="size-5" />}
    </button>
  );

  return (
    <div ref={box} className="relative flex items-center">
      <button
        type="button"
        aria-label={isListening ? "Stop dictating" : "Dictate"}
        aria-pressed={isListening}
        title={disabledReason ?? (isListening ? "Stop" : "Speak: your words are typed into the box")}
        disabled={Boolean(disabledReason) || isBusy}
        className={cn(
          "flex size-9 items-center justify-center rounded-full disabled:opacity-40",
          isListening ? "bg-error text-on-error" : "text-on-surface-variant hover:bg-on-surface/8",
        )}
        onClick={onToggle}
      >
        <Icon name={isListening ? "stopCircle" : "mic"} className="size-5" />
      </button>
      <button
        type="button"
        aria-label="How to dictate"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        disabled={isListening}
        className="flex h-9 w-6 items-center justify-center rounded-full text-on-surface-variant hover:bg-on-surface/8 disabled:opacity-40"
        onClick={() => setIsOpen((open) => !open)}
      >
        <Icon name="keyboardArrowDown" className="size-4" />
      </button>
      {isOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label="How to dictate"
          className="shadow-lg absolute right-0 bottom-full z-20 mb-2 flex min-w-72 flex-col overflow-hidden rounded-medium bg-surface-container py-2 ring-1 ring-outline-variant"
        >
          {engines.map((option) => item(option, option.value === engine, onEngine))}
          {languages.length ? (
            <>
              <div className="my-1 border-t border-outline-variant" />
              <p className="px-3 py-1 text-label-medium text-on-surface-variant">Speaking in</p>
              {languages.map((option) => item(option, option.value === language, onLanguage))}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
