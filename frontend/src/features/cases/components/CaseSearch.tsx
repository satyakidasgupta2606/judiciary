import { useState, type SyntheticEvent } from "react";
import { Link } from "react-router";
import { Button } from "@/shared/components/Button";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { SearchBar } from "@/shared/components/SearchBar";
import { encodeSegment } from "@/shared/lib/api";
import { cn } from "@/shared/lib/cn";
import { useCases } from "../hooks";
import type { Case } from "../types";
import { CaseCard } from "./CaseCard";

type CaseSearchProps = {
  /** List every case before any search (the case list page); otherwise results appear on demand. */
  isShowingAllInitially?: boolean;
  /** `cards` for the case list page, `list` (compact rows) above a case's details. */
  variant?: "cards" | "list";
  currentCaseId?: string | null;
  /** The case section a chosen case opens ("" for Case Details). */
  section?: string;
};

/**
 * "Search cases": a search field with Search and Show All. Matches the case
 * number, court, case name, parties and lawyers.
 */
export function CaseSearch({
  isShowingAllInitially = false,
  variant = "list",
  currentCaseId = null,
  section = "",
}: CaseSearchProps) {
  const [input, setInput] = useState("");
  // null: no results shown yet; "": every case; otherwise the search text.
  const [query, setQuery] = useState<string | null>(isShowingAllInitially ? "" : null);
  const cases = useCases(query ?? "", { isEnabled: query !== null });
  // The same list may already be cached (the case picker loads every case), so results
  // are shown only once the user has searched or asked for all.
  const isShowingResults = query !== null;
  const items = isShowingResults ? (cases.data?.pages.flatMap((page) => page.items) ?? []) : [];

  function handleSearch(event: SyntheticEvent) {
    event.preventDefault();
    setQuery(input.trim());
  }

  const helperText =
    query === null
      ? "Search for a case, or click Show All to browse every case."
      : cases.isSuccess
        ? query
          ? `${items.length}${cases.hasNextPage ? "+" : ""} case${items.length === 1 ? "" : "s"} matching “${query}”.`
          : `All cases (${items.length}${cases.hasNextPage ? "+" : ""}).`
        : "";

  return (
    <section aria-labelledby="case-search-heading" className="flex flex-col gap-3">
      <h2
        id="case-search-heading"
        className="border-b border-outline-variant pb-2 text-label-large tracking-[0.1em] text-primary uppercase"
      >
        Search cases
      </h2>
      <form
        role="search"
        onSubmit={handleSearch}
        className="flex flex-col gap-2 medium:flex-row medium:items-start"
      >
        <SearchBar
          className="flex-1"
          label="Search cases"
          value={input}
          placeholder="Case number, name, court, party or lawyer…"
          onChange={(event) => setInput(event.target.value)}
        />
        <div className="flex items-center gap-2 medium:h-14">
          <Button type="submit" icon="search">
            Search
          </Button>
          <Button
            variant="tonal"
            onClick={() => {
              setInput("");
              setQuery("");
            }}
          >
            Show All
          </Button>
          {isShowingResults && !isShowingAllInitially ? (
            <Button
              variant="text"
              onClick={() => {
                setInput("");
                setQuery(null);
              }}
            >
              Hide
            </Button>
          ) : null}
        </div>
      </form>
      <p className="text-body-medium text-on-surface-variant" aria-live="polite">
        {helperText}
      </p>

      {isShowingResults && cases.isPending ? <LoadingState label="Searching cases…" /> : null}
      <ErrorNotice error={cases.error} title="Could not search cases" onRetry={() => void cases.refetch()} />
      {isShowingResults && cases.isSuccess && !items.length ? (
        <EmptyState>
          {query ? "No cases match your search." : "No cases yet. Create the first one."}
        </EmptyState>
      ) : null}

      {variant === "cards" ? (
        <ul className="grid gap-3 expanded:grid-cols-2 large:grid-cols-3">
          {items.map((legalCase) => (
            <li key={legalCase.id}>
              <CaseCard legalCase={legalCase} section={section} />
            </li>
          ))}
        </ul>
      ) : items.length ? (
        <ul className="flex flex-col divide-y divide-outline-variant overflow-hidden rounded-medium border border-outline-variant">
          {items.map((legalCase) => (
            <CaseResultRow
              key={legalCase.id}
              legalCase={legalCase}
              section={section}
              isCurrent={legalCase.id === currentCaseId}
            />
          ))}
        </ul>
      ) : null}
      {isShowingResults && cases.hasNextPage ? (
        <Button
          variant="text"
          className="self-center"
          isLoading={cases.isFetchingNextPage}
          onClick={() => void cases.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </section>
  );
}

function CaseResultRow({
  legalCase,
  section,
  isCurrent,
}: {
  legalCase: Case;
  section: string;
  isCurrent: boolean;
}) {
  const base = `/cases/${encodeSegment(legalCase.id)}`;
  return (
    <li>
      <Link
        to={section ? `${base}/${section}` : base}
        aria-current={isCurrent ? "page" : undefined}
        className={cn(
          "state-layer flex min-h-16 items-center gap-4 px-4 py-2",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          isCurrent && "bg-secondary-container text-on-secondary-container",
        )}
      >
        <Icon name="gavel" className="text-on-surface-variant" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body-large">
            {legalCase.case_number}
            {legalCase.case_name ? ` — ${legalCase.case_name}` : ""}
          </span>
          <span className="truncate text-body-small text-on-surface-variant">
            {legalCase.court} · {legalCase.short_case_name}
          </span>
        </span>
        {isCurrent ? <span className="text-label-medium">Open</span> : <Icon name="chevronRight" />}
      </Link>
    </li>
  );
}
