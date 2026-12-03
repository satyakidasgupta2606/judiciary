import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import type { IconName } from "@/shared/lib/iconPaths";
import { Icon } from "./Icon";

const noticeStyles = cva("flex gap-3 rounded-medium px-4 py-3 text-body-medium", {
  variants: {
    tone: {
      info: "bg-surface-container-high text-on-surface",
      warning: "bg-warning-container text-on-warning-container",
      error: "bg-error-container text-on-error-container",
      success: "bg-success-container text-on-success-container",
    },
  },
  defaultVariants: { tone: "info" },
});

const ICONS: Record<"info" | "warning" | "error" | "success", IconName> = {
  info: "info",
  warning: "warning",
  error: "error",
  success: "checkCircle",
};

type NoticeProps = VariantProps<typeof noticeStyles> & {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
};

/** Inline message on a tonal container. Errors are announced (role="alert"). */
export function Notice({ tone, title, children, action, className }: NoticeProps) {
  const resolvedTone = tone ?? "info";
  return (
    <div
      role={resolvedTone === "error" ? "alert" : "status"}
      className={cn(noticeStyles({ tone: resolvedTone }), className)}
    >
      <Icon name={ICONS[resolvedTone]} className="mt-0.5 size-5" />
      <div className="min-w-0 flex-1">
        <p className="text-title-small">{title}</p>
        {children ? <div className="mt-1">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}
