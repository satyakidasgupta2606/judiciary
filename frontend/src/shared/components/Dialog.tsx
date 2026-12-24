import { cva, type VariantProps } from "class-variance-authority";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { IconButton } from "./IconButton";

const dialogStyles = cva(
  "bg-surface-container p-0 text-on-surface shadow-elevation-3 backdrop:bg-scrim/40 open:flex open:flex-col",
  {
    variants: {
      variant: {
        basic: "m-auto w-[min(560px,calc(100vw-48px))] rounded-extra-large",
        // Wide forms (e.g. a model's pricing schedule); still a basic dialog, just wider.
        wide: "m-auto max-h-[calc(100dvh-48px)] w-[min(1100px,calc(100vw-48px))] rounded-extra-large",
        "side-sheet":
          "my-0 mr-0 ml-auto h-dvh max-h-dvh w-[min(360px,calc(100vw-56px))] rounded-l-large bg-surface-container-low",
      },
    },
    defaultVariants: { variant: "basic" },
  },
);

type DialogProps = VariantProps<typeof dialogStyles> & {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** Shown just right of the title, e.g. a button for more about it. */
  headerAction?: ReactNode;
  /** A line under the title, e.g. a case's name under its number. */
  subtitle?: ReactNode;
  /** A bar above the title, e.g. who is signed in. */
  topBar?: ReactNode;
};

/**
 * M3 dialog on the native <dialog> element: showModal() makes the page inert
 * (focus stays inside) and Esc closes it.
 */
export function Dialog({
  isOpen,
  onClose,
  title,
  children,
  actions,
  headerAction,
  subtitle,
  topBar,
  variant,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (isOpen && !element.open) {
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
    } else if (!isOpen && element.open) {
      if (typeof element.close === "function") element.close();
      else element.removeAttribute("open");
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // Only this dialog's own close and Escape: React passes a nested dialog's events up to
      // the dialogs around it, which would close them too.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      className={dialogStyles({ variant })}
    >
      {topBar ? <div className="border-b border-outline-variant px-6 py-3">{topBar}</div> : null}
      <div className="flex flex-col gap-1 px-6 pt-6 pb-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2
            id={titleId}
            className={cn(
              !headerAction && "flex-1",
              variant === "side-sheet" ? "text-title-large" : "text-headline-small",
            )}
          >
            {title}
          </h2>
          {headerAction ? (
            <>
              {headerAction}
              <span className="flex-1" />
            </>
          ) : null}
          {variant === "side-sheet" ? <IconButton icon="close" label="Close" onClick={onClose} /> : null}
        </div>
        {subtitle ? <div className="text-body-large text-on-surface-variant">{subtitle}</div> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 text-body-medium text-on-surface-variant">
        {children}
      </div>
      {actions ? (
        <div className="flex justify-end gap-2 px-6 pt-4 pb-6">{actions}</div>
      ) : (
        <div className="pb-6" />
      )}
    </dialog>
  );
}
