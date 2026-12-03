import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SnackbarContext, type SnackbarMessage } from "@/shared/lib/snackbar";
import { IconButton } from "./IconButton";

const SNACKBAR_DURATION_MS = 4000;

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<SnackbarMessage | null>(null);
  const nextId = useRef(0);

  const showSnackbar = useCallback((text: string) => {
    nextId.current += 1;
    setMessage({ id: nextId.current, text });
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), SNACKBAR_DURATION_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <SnackbarContext.Provider value={showSnackbar}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-snackbar flex justify-center px-4"
      >
        {message ? (
          <div
            key={message.id}
            className="pointer-events-auto flex min-h-12 max-w-xl items-center gap-2 rounded-extra-small bg-inverse-surface py-1 pr-1 pl-4 text-body-medium text-inverse-on-surface shadow-elevation-3"
          >
            <span className="py-2">{message.text}</span>
            <IconButton
              icon="close"
              label="Dismiss"
              className="text-inverse-on-surface"
              onClick={() => setMessage(null)}
            />
          </div>
        ) : null}
      </div>
    </SnackbarContext.Provider>
  );
}
