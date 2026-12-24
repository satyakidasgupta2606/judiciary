import { Link, useLocation } from "react-router";
import { MenuButton } from "@/shared/components/MenuButton";
import { menuBarItemStyles } from "@/shared/components/menuBarItemStyles";
import { useCurrentCaseId } from "../currentCase";
import { cn } from "@/shared/lib/cn";
import { isTargetActive, resolveTarget, targetDisabledReason } from "../menu";
import { useVisibleMenu } from "../useVisibleMenu";

/** Horizontal menu bar for expanded windows and wider; compact windows use the navigation drawer. */
export function MenuBar() {
  const { pathname } = useLocation();
  const caseId = useCurrentCaseId();
  const menu = useVisibleMenu();

  return (
    <nav aria-label="Main" className="hidden items-center gap-1 expanded:flex">
      {menu.map((entry) => {
        if ("items" in entry) {
          const items = entry.items.map((item) => ({
            label: item.label,
            icon: item.icon,
            to: resolveTarget(item.target, caseId),
            isActive: isTargetActive(item.target, pathname, caseId),
            disabledReason: targetDisabledReason(item.target, caseId),
          }));
          return (
            <MenuButton
              key={entry.label}
              label={entry.label}
              isActive={items.some((item) => item.isActive)}
              items={items}
            />
          );
        }
        const isActive = isTargetActive(entry.target, pathname, caseId);
        const disabledReason = targetDisabledReason(entry.target, caseId);
        if (disabledReason) {
          return (
            <span
              key={entry.label}
              role="link"
              aria-disabled="true"
              tabIndex={0}
              title={disabledReason}
              className={cn(menuBarItemStyles(false), "cursor-not-allowed opacity-38")}
            >
              {entry.label}
            </span>
          );
        }
        return (
          <Link
            key={entry.label}
            to={resolveTarget(entry.target, caseId)}
            aria-current={isActive ? "page" : undefined}
            className={menuBarItemStyles(isActive)}
          >
            {entry.label}
          </Link>
        );
      })}
    </nav>
  );
}
