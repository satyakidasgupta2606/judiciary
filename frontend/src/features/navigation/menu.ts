import type { IconName } from "@/shared/lib/iconPaths";

/** Where a menu item goes: an app page, or a section of the current case. */
export type MenuTarget = { kind: "page"; path: string } | { kind: "case"; section: string };

export type MenuLink = { label: string; icon: IconName; target: MenuTarget; isAdminOnly?: boolean };
export type MenuEntry = { label: string; icon: IconName } & ({ target: MenuTarget } | { items: MenuLink[] });

/** The app's menu bar (top level, and the items of each drop-down). */
export const MENU: MenuEntry[] = [
  {
    label: "Case",
    icon: "gavel",
    items: [
      { label: "New", icon: "add", target: { kind: "page", path: "/cases/new" } },
      { label: "New Writ Petition", icon: "description", target: { kind: "page", path: "/writ-petition" } },
      { label: "Case Details", icon: "article", target: { kind: "case", section: "" } },
      { label: "Court Proceedings", icon: "mic", target: { kind: "case", section: "proceedings" } },
      { label: "Analyze Judgement", icon: "balance", target: { kind: "case", section: "analyses" } },
    ],
  },
  { label: "Documents", icon: "description", target: { kind: "case", section: "documents" } },
  { label: "Ask AI", icon: "forum", target: { kind: "case", section: "assistant" } },
  { label: "Roster", icon: "calendarMonth", target: { kind: "page", path: "/roster" } },
  {
    label: "Court Room",
    icon: "meetingRoom",
    items: [
      { label: "Today's Hearing", icon: "today", target: { kind: "page", path: "/court-room" } },
      { label: "Previous Hearing", icon: "history", target: { kind: "page", path: "/court-room/previous" } },
      { label: "Witness", icon: "person", target: { kind: "case", section: "witnesses" } },
    ],
  },
  { label: "Payment", icon: "payments", target: { kind: "page", path: "/payment" } },
  {
    label: "Master",
    icon: "settings",
    items: [
      { label: "Embed/Manage", icon: "bolt", target: { kind: "case", section: "embeddings" } },
      {
        label: "Add Model",
        icon: "add",
        target: { kind: "page", path: "/master/models/new" },
        isAdminOnly: true,
      },
      {
        label: "Update Model",
        icon: "smartToy",
        target: { kind: "page", path: "/master/models" },
        isAdminOnly: true,
      },
      {
        label: "Thinking Levels",
        icon: "psychology",
        target: { kind: "page", path: "/master/thinking-levels" },
        isAdminOnly: true,
      },
      {
        label: "Charges",
        icon: "receiptLong",
        target: { kind: "page", path: "/master/charges" },
        isAdminOnly: true,
      },
      {
        label: "Advocates",
        icon: "gavel",
        target: { kind: "page", path: "/master/advocates" },
        isAdminOnly: true,
      },
      {
        label: "Judges",
        icon: "accountBalance",
        target: { kind: "page", path: "/master/judges" },
        isAdminOnly: true,
      },
      {
        label: "States",
        icon: "balance",
        target: { kind: "page", path: "/master/states" },
        isAdminOnly: true,
      },
      { label: "Profile", icon: "person", target: { kind: "page", path: "/master/profile" } },
    ],
  },
];

/** Why a menu item can't be opened now: a case section needs a current case. Null: it can. */
export const NO_CASE_REASON = "Choose a case first (Current case, at the top)";

export function targetDisabledReason(target: MenuTarget, caseId: string | null): string | null {
  return target.kind === "case" && !caseId ? NO_CASE_REASON : null;
}

/**
 * The address of a menu target. A case section needs a current case; without
 * one it opens the case list, which then continues to that section.
 */
export function resolveTarget(target: MenuTarget, caseId: string | null): string {
  if (target.kind === "page") return target.path;
  if (!caseId) return target.section ? `/?next=${target.section}` : "/";
  const base = `/cases/${encodeURIComponent(caseId)}`;
  return target.section ? `${base}/${target.section}` : base;
}

/** Whether a target is the page being shown (exact for pages and Case Details). */
export function isTargetActive(target: MenuTarget, pathname: string, caseId: string | null): boolean {
  if (target.kind === "page") return pathname === target.path;
  if (!caseId) return false;
  const shown = safeDecode(pathname).replace(/\/$/, "");
  return shown === safeDecode(resolveTarget(target, caseId));
}

function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
