import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

/** A list that shows 5 rows (h-14 each, plus their 1px lines) and scrolls when there are more. */
export function ScrollingRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul
      aria-label={label}
      className="max-h-[calc(17.5rem+6px)] divide-y divide-outline-variant overflow-y-auto rounded-medium border border-outline-variant"
    >
      {children}
    </ul>
  );
}

export function ScrollingRow({ isMuted = false, children }: { isMuted?: boolean; children: ReactNode }) {
  return (
    <li className={cn("flex h-14 items-center gap-2 pr-2 pl-4", isMuted && "text-on-surface-variant")}>
      {children}
    </li>
  );
}
