import { cn } from "@/shared/lib/cn";

/** Shared look of menu-bar buttons and links: the active one is primary with an underline.
 * The underline uses ::before because the state layer owns ::after. */
export function menuBarItemStyles(isActive: boolean) {
  return cn(
    "state-layer relative flex h-12 items-center gap-0.5 rounded-full px-3 text-title-small whitespace-nowrap",
    "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
    "before:absolute before:inset-x-3 before:bottom-1 before:h-0.75 before:rounded-full",
    isActive ? "text-primary before:bg-primary" : "text-on-surface-variant",
  );
}
