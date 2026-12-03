import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/shared/lib/cn";

const cardStyles = cva("rounded-medium p-4 text-on-surface", {
  variants: {
    variant: {
      filled: "bg-surface-container-highest",
      outlined: "border border-outline-variant bg-surface",
      elevated: "bg-surface-container-low shadow-elevation-1",
      tonal: "bg-surface-container",
    },
  },
  defaultVariants: { variant: "tonal" },
});

type CardProps = HTMLAttributes<HTMLDivElement> & VariantProps<typeof cardStyles>;

export function Card({ variant, className, ...props }: CardProps) {
  return <div className={cn(cardStyles({ variant }), className)} {...props} />;
}
