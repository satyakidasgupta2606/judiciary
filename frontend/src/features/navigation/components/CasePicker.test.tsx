import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { CasePicker } from "./CasePicker";

const CASES = [
  {
    id: "wp-c-640-2025",
    case_number: "W.P.(C) No. 640/2025 PIL-W",
    case_name: "ADR v. ECI",
    court: "Supreme Court",
    short_case_name: "SIR",
  },
  {
    id: "wp-c-1-2026",
    case_number: "W.P.(C) No. 1/2026",
    case_name: "A v. B",
    court: "High Court",
    short_case_name: "",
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
    http.get(`${API}/cases/:id`, ({ params }) =>
      HttpResponse.json(CASES.find((item) => item.id === params.id)),
    ),
  );
  return queries;
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderPicker() {
  renderWithClient(
    <MemoryRouter initialEntries={["/cases/wp-c-1-2026/documents"]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <CasePicker />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("CasePicker", () => {
  afterEach(() => sessionStorage.clear());

  it("lists no cases until something is typed, then searches and switches the current case", async () => {
    const queries = useCasesApi();
    renderPicker();
    const box = screen.getByRole("combobox", { name: "Current case" });
    await userEvent.click(box);
    // Hundreds of cases: none are listed (or fetched) before typing.
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("Type a case number, name, party or advocate.")).toBeInTheDocument();
    expect(queries).toEqual([]);

    await userEvent.type(box, "640");
    const option = await screen.findByRole("option", { name: /W\.P\.\(C\) No\. 640\/2025 PIL-W/ });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(queries).toContain("640");
    await userEvent.click(option);
    await waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent("/cases/wp-c-640-2025/documents"),
    );
    expect(await screen.findByDisplayValue("W.P.(C) No. 640/2025 PIL-W · SIR")).toBeInTheDocument();
  });

  it("shows the search hint, not a case, when none is chosen in this tab", () => {
    useCasesApi();
    renderWithClient(
      <MemoryRouter initialEntries={["/"]}>
        <CasePicker variant="bar" />
      </MemoryRouter>,
    );
    const box = screen.getByRole("combobox", { name: "Current case" });
    expect(box).toHaveValue("");
    expect(box).toHaveAttribute("placeholder", "Type a case number, name, party or advocate.");
  });
});
