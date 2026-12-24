import { Link, useLocation } from "react-router";
import { Dialog } from "@/shared/components/Dialog";
import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { useCurrentCaseId } from "../currentCase";
import { isTargetActive, resolveTarget, targetDisabledReason, type MenuLink } from "../menu";
import { CasePicker } from "./CasePicker";
import { useVisibleMenu } from "../useVisibleMenu";

type NavigationDrawerProps = { isOpen: boolean; onClose: () => void };

/** M3 modal navigation drawer: the same menu for compact and medium windows. */
export function NavigationDrawer({ isOpen, onClose }: NavigationDrawerProps) {
  const { pathname } = useLocation();
  const caseId = useCurrentCaseId();
  const menu = useVisibleMenu();

  const renderLink = (item: Pick<MenuLink, "label" | "icon" | "target">, isNested: boolean) => {
    const isActive = isTargetActive(item.target, pathname, caseId);
    const disabledReason = targetDisabledReason(item.target, caseId);
    if (disabledReason) {
      return (
        <li key={item.label}>
          <span
            role="link"
            aria-disabled="true"
            tabIndex={0}
            title={disabledReason}
            className={cn(
              "flex h-14 cursor-not-allowed items-center gap-3 rounded-full px-4 text-label-large text-on-surface/38",
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              isNested && "pl-8",
            )}
          >
            <Icon name={item.icon} className="size-6" />
            {item.label}
          </span>
        </li>
      );
    }
    return (
      <li key={item.label}>
        <Link
          to={resolveTarget(item.target, caseId)}
          onClick={onClose}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "state-layer flex h-14 items-center gap-3 rounded-full px-4 text-label-large",
            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
            isNested && "pl-8",
            isActive ? "bg-secondary-container text-on-secondary-container" : "text-on-surface-variant",
          )}
        >
          <Icon name={item.icon} className="size-6" />
          {item.label}
        </Link>
      </li>
    );
  };

  return (
    <Dialog variant="side-sheet" isOpen={isOpen} onClose={onClose} title="Menu">
      <div className="flex flex-col gap-4">
        <CasePicker />
        <nav aria-label="Main">
          <ul className="flex flex-col">
            {menu.map((entry) =>
              "items" in entry ? (
                <li key={entry.label}>
                  <p className="px-4 pt-4 pb-1 text-title-small text-on-surface-variant">{entry.label}</p>
                  <ul>{entry.items.map((item) => renderLink(item, true))}</ul>
                </li>
              ) : (
                renderLink(entry, false)
              ),
            )}
          </ul>
        </nav>
      </div>
    </Dialog>
  );
}
