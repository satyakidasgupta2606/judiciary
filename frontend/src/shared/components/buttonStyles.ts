import { cva } from "class-variance-authority";

/**
 * M3 common buttons: 40 px high, full radius, label-large, 24 px padding (16 px on
 * the icon side), 48 px touch target. Disabled per M3: content on-surface at 38 %,
 * containers on-surface at 12 %, no elevation.
 */
export const buttonStyles = cva(
  "state-layer touch-target inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-6 " +
    "text-label-large whitespace-nowrap transition-shadow duration-200 ease-standard motion-reduce:transition-none " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
    "disabled:pointer-events-none disabled:text-on-surface/38 disabled:shadow-none " +
    // Disabled with a reason (focusable, see Button's disabledReason): same look.
    "aria-disabled:cursor-not-allowed aria-disabled:text-on-surface/38 aria-disabled:shadow-none",
  {
    variants: {
      variant: {
        filled:
          "bg-primary text-on-primary hover:shadow-elevation-1 disabled:bg-on-surface/12 aria-disabled:bg-on-surface/12",
        tonal:
          "bg-secondary-container text-on-secondary-container hover:shadow-elevation-1 disabled:bg-on-surface/12 aria-disabled:bg-on-surface/12",
        outlined:
          "border border-outline text-primary disabled:border-on-surface/12 aria-disabled:border-on-surface/12",
        text: "px-3 text-primary",
        elevated:
          "bg-surface-container-low text-primary shadow-elevation-1 hover:shadow-elevation-2 disabled:bg-on-surface/12 aria-disabled:bg-on-surface/12",
        // Not an M3 type: a filled button in the error colour, for destructive actions.
        danger:
          "bg-error text-on-error hover:shadow-elevation-1 disabled:bg-on-surface/12 aria-disabled:bg-on-surface/12",
      },
    },
    defaultVariants: { variant: "filled" },
  },
);
