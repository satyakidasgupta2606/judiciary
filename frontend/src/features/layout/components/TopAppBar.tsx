import { useState } from "react";
import { Link } from "react-router";
import { Icon } from "@/shared/components/Icon";
import { IconButton } from "@/shared/components/IconButton";
import { CasePicker } from "@/features/navigation/components/CasePicker";
import { MenuBar } from "@/features/navigation/components/MenuBar";
import { NavigationDrawer } from "@/features/navigation/components/NavigationDrawer";

/**
 * M3 top app bar with the main menu. Expanded windows and wider show the menu bar
 * and the current-case picker; narrower windows open them from the menu button.
 */
export function TopAppBar({ onOpenPanel }: { onOpenPanel: () => void }) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  return (
    <header className="sticky top-0 z-app-bar flex h-16 items-center gap-2 border-b border-outline-variant bg-surface px-2 medium:px-4">
      <IconButton
        icon="menu"
        label="Open menu"
        className="expanded:hidden"
        onClick={() => setIsDrawerOpen(true)}
      />
      <Link
        to="/"
        className="state-layer flex min-h-12 min-w-0 shrink items-center gap-2 rounded-full px-3 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Icon name="balance" className="text-primary" />
        <span className="truncate text-title-large expanded:hidden extra-large:inline">
          Assistance to Judges/Lawyers
        </span>
      </Link>
      <MenuBar />
      <span className="flex-1" />
      <CasePicker variant="bar" className="hidden w-96 expanded:flex" />
      <IconButton icon="tune" label="Usage and settings" className="large:hidden" onClick={onOpenPanel} />
      <NavigationDrawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)} />
    </header>
  );
}
