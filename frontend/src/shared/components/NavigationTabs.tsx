import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";
import { cn } from "@/shared/lib/cn";

export type NavigationTab = { to: string; label: string; isEnd?: boolean };

/** M3 primary tabs (scrollable) for sections within a page; the current tab stays in view. */
export function NavigationTabs({ tabs, label }: { tabs: NavigationTab[]; label: string }) {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const current = nav.current?.querySelector('[aria-current="page"]');
    if (current && "scrollIntoView" in current)
      current.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav
      ref={nav}
      aria-label={label}
      className="-mx-4 overflow-x-auto border-b border-outline-variant medium:-mx-6"
    >
      <ul className="flex min-w-max px-4 medium:px-6">
        {tabs.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.isEnd ?? false}
              className={({ isActive }) =>
                cn(
                  "state-layer relative flex h-12 items-center px-4 text-title-small whitespace-nowrap",
                  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  "after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t-full",
                  isActive ? "text-primary after:bg-primary" : "text-on-surface-variant",
                )
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
