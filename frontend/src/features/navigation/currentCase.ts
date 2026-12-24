import { useEffect } from "react";
import { useMatch } from "react-router";

const CURRENT_CASE_KEY = "judiciary.current_case_id";

// The current case lasts for this browser tab only (sessionStorage): a new visit, or signing in
// again, starts with no case chosen. Earlier versions kept it in localStorage: dropped once here.
try {
  localStorage.removeItem(CURRENT_CASE_KEY);
} catch {
  /* storage disabled */
}

function readStoredCaseId(): string | null {
  try {
    return sessionStorage.getItem(CURRENT_CASE_KEY);
  } catch {
    return null;
  }
}

export function storeCurrentCaseId(caseId: string | null) {
  try {
    if (caseId) sessionStorage.setItem(CURRENT_CASE_KEY, caseId);
    else sessionStorage.removeItem(CURRENT_CASE_KEY);
  } catch {
    /* storage disabled: the current case lasts for this page only */
  }
}

/**
 * The case the menu works on: the case in the address when one is open,
 * otherwise the last case opened in this tab (none on a new visit or after signing out).
 */
export function useCurrentCaseId(): string | null {
  const match = useMatch("/cases/:caseId/*");
  const caseId = match?.params.caseId;
  const urlCaseId = caseId && caseId !== "new" ? caseId : null;
  useEffect(() => {
    if (urlCaseId) storeCurrentCaseId(urlCaseId);
  }, [urlCaseId]);
  return urlCaseId ?? readStoredCaseId();
}

/** The section of the case being shown ("" for Case Details), or null off a case page. */
export function useCurrentCaseSection(): string | null {
  const match = useMatch("/cases/:caseId/*");
  if (!match || match.params.caseId === "new") return null;
  return (match.params["*"] ?? "").split("/")[0] ?? "";
}
