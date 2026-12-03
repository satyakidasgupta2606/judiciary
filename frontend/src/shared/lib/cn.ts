import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the M3 token names, so `text-title-large` (a size) and
// `text-on-surface` (a colour) are not treated as conflicting classes.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "headline-medium",
        "headline-small",
        "title-large",
        "title-medium",
        "title-small",
        "body-large",
        "body-medium",
        "body-small",
        "label-large",
        "label-medium",
        "label-small",
      ],
      radius: ["extra-small", "small", "medium", "large", "extra-large"],
      shadow: ["elevation-1", "elevation-2", "elevation-3"],
      ease: ["standard", "emphasized-decelerate", "emphasized-accelerate"],
      breakpoint: ["medium", "expanded", "large", "extra-large"],
    },
  },
});

/** Join conditional classes; later classes win over conflicting earlier ones. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
