import { cn } from "@/shared/lib/cn";
import { ICON_PATHS, type IconName } from "@/shared/lib/iconPaths";

type IconProps = {
  name: IconName;
  className?: string;
  /** Leave out for decorative icons (hidden from assistive tech). */
  label?: string;
};

/** Material Symbols (Outlined), 24 px by default, inlined as SVG (§3.10.6). */
export function Icon({ name, className, label }: IconProps) {
  return (
    <svg
      viewBox="0 -960 960 960"
      className={cn("size-6 shrink-0 fill-current", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
