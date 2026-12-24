import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router";
import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";
import { menuBarItemStyles } from "./menuBarItemStyles";

export type MenuButtonItem = {
  label: string;
  icon: IconName;
  to: string;
  isActive: boolean;
  /** Shown greyed out with this reason (on hover), and not opened. */
  disabledReason?: string | null;
};

type MenuButtonProps = { label: string; isActive: boolean; items: MenuButtonItem[] };

/**
 * A menu-bar button that opens an M3 menu of links. Opens on click, Enter,
 * Space or ArrowDown; arrow keys, Home and End move between items; Escape
 * closes and returns focus to the button; clicking outside closes it.
 */
export function MenuButton({ label, isActive, items }: MenuButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const { pathname } = useLocation();

  useEffect(() => setIsOpen(false), [pathname]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  const getItems = () => [...(container.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  function focusItem(index: number) {
    const elements = getItems();
    if (elements.length) elements[(index + elements.length) % elements.length]?.focus();
  }

  function openAndFocus(index: number) {
    setIsOpen(true);
    requestAnimationFrame(() => focusItem(index));
  }

  function handleButtonKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openAndFocus(0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openAndFocus(-1);
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent) {
    const elements = getItems();
    const index = elements.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 };
    if (event.key in moves) {
      event.preventDefault();
      focusItem(moves[event.key] ?? 0);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
      button.current?.focus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  return (
    <div ref={container} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((isOpenNow) => !isOpenNow)}
        onKeyDown={handleButtonKeyDown}
        className={menuBarItemStyles(isActive)}
      >
        {label}
        <Icon
          name="arrowDropDown"
          className={cn(
            "size-5 transition-transform duration-150 ease-standard motion-reduce:transition-none",
            isOpen && "rotate-180",
          )}
        />
      </button>
      {isOpen ? (
        <ul
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKeyDown}
          className="absolute top-full left-0 z-app-bar mt-1 min-w-56 rounded-extra-small bg-surface-container py-2 shadow-elevation-2"
        >
          {items.map((item) => (
            <li key={item.to + item.label} role="none">
              {item.disabledReason ? (
                <span
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled="true"
                  title={item.disabledReason}
                  className="flex h-12 cursor-not-allowed items-center gap-3 px-3 text-label-large whitespace-nowrap text-on-surface/38 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <Icon name={item.icon} className="size-5" />
                  {item.label}
                </span>
              ) : (
                <Link
                  role="menuitem"
                  to={item.to}
                  aria-current={item.isActive ? "page" : undefined}
                  onClick={() => setIsOpen(false)}
                  className={cn(
                    "state-layer flex h-12 items-center gap-3 px-3 text-label-large whitespace-nowrap",
                    "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                    item.isActive ? "bg-secondary-container text-on-secondary-container" : "text-on-surface",
                  )}
                >
                  <Icon name={item.icon} className="size-5 text-on-surface-variant" />
                  {item.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
