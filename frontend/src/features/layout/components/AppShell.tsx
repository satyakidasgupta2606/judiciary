import { useState } from "react";
import { Outlet } from "react-router";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { Region } from "@/shared/components/Region";
import { ApiError } from "@/shared/lib/apiError";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { useMe } from "@/features/users/hooks";
import { AccessDenied } from "./AccessDenied";
import { SidePanelContent } from "./SidePanelContent";
import { TopAppBar } from "./TopAppBar";

/**
 * Window size classes (§3.10.5): compact/medium/expanded show one pane and open
 * usage & settings as a modal side sheet; large and up show it as a standing side sheet.
 */
export function AppShell() {
  const me = useMe();
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  if (me.isPending) return <LoadingState label="Loading your account…" />;
  if (me.error instanceof ApiError && me.error.code === "not_allowed") return <AccessDenied />;
  if (me.isError) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <ErrorNotice error={me.error} title="Could not load your account" onRetry={() => void me.refetch()} />
      </main>
    );
  }

  return (
    <PreferencesProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-snackbar focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-on-primary"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <div className="flex min-w-0 flex-1 flex-col">
          <TopAppBar onOpenPanel={() => setIsPanelOpen(true)} />
          <main id="main" className="w-full max-w-6xl flex-1 px-4 pb-24 medium:px-6">
            <Region>
              <Outlet />
            </Region>
          </main>
        </div>
        <aside
          aria-label="Usage and settings"
          className="sticky top-0 hidden h-dvh w-90 shrink-0 overflow-y-auto bg-surface-container-low p-4 large:block"
        >
          <SidePanelContent />
        </aside>
      </div>
      <Dialog
        variant="side-sheet"
        isOpen={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        title="Usage and settings"
      >
        {isPanelOpen ? <SidePanelContent /> : null}
      </Dialog>
    </PreferencesProvider>
  );
}
