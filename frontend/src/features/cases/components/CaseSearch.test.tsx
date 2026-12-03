import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { createTestQueryClient, renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { caseKeys } from "../hooks";
import { CaseSearch } from "./CaseSearch";

const CASES = [
  {
    id: "wp-c-640-2025",
    case_number: "WP(C) 640/2025",
    case_name: "ADR v. ECI",
    court: "Supreme Court",
    short_case_name: "SIR",
  },
  {
    id: "wp-c-1-2026",
    case_number: "WP(C) 1/2026",
    case_name: "",
    court: "High Court",
    short_case_name: "ABC",
  },
];

function useCasesApi() {
  const queries: string[] = [];
  server.use(
    http.get(`${API}/cases`, ({ request }) => {
      const query = new URL(request.url).searchParams.get("query") ?? "";
      queries.push(query);
      const items = CASES.filter((item) => JSON.stringify(item).toLowerCase().includes(query.toLowerCase()));
      return HttpResponse.json({ items, next_cursor: null });
    }),
  );
  return queries;
}

function renderSearch() {
  const queryClient = createTestQueryClient();
  // The case picker may already have loaded every case: that must not show as results.
  queryClient.setQueryData(caseKeys.list(""), {
    pages: [{ items: CASES, next_cursor: null }],
    pageParams: [null],
  });
  return renderWithClient(
    <MemoryRouter>
      <CaseSearch currentCaseId="wp-c-640-2025" />
    </MemoryRouter>,
    queryClient,
  );
}

describe("CaseSearch", () => {
  it("shows no results until the user searches or clicks Show All", async () => {
    const queries = useCasesApi();
    renderSearch();
    expect(
      screen.getByText("Search for a case, or click Show All to browse every case."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(queries).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Show All" }));
    expect(await screen.findByText("All cases (2).")).toBeInTheDocument();
    expect(queries).toEqual([""]); // Show All refreshes the list from the server
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /WP\(C\) 640\/2025/ })).toHaveAttribute("aria-current", "page");
  });

  it("lists matching cases that open their details when the user searches", async () => {
    const queries = useCasesApi();
    renderSearch();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search cases" }), "high court{enter}");
    expect(await screen.findByText("1 case matching “high court”.")).toBeInTheDocument();
    expect(queries).toEqual(["high court"]);
    expect(screen.getByRole("link", { name: /WP\(C\) 1\/2026/ })).toHaveAttribute(
      "href",
      "/cases/wp-c-1-2026",
    );

    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
