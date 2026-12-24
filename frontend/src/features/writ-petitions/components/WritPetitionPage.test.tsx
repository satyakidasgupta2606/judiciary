import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Outlet, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { CaseWritPetitionPage, NewWritPetitionPage } from "./WritPetitionPage";

const CASE = { id: "c1", case_number: "W.P.(C) No. 118/2026", petitioner_names: [], respondent_names: [] };
const PROMPTS = [
  {
    key: "cause_title",
    title: "Cause Title",
    role: "You are an expert drafter.",
    task: "Draft the Cause Title.",
    inputs: "• Court Name: [____]",
    rules: "• Output ONLY the block.",
  },
  {
    key: "synopsis",
    title: "Synopsis",
    role: "You are a Senior Advocate.",
    task: "Write a Synopsis.",
    inputs: "",
    rules: "• Under 350 words.",
  },
];
const PETITION = {
  id: "p1",
  title: "Writ Petition — W.P.(C) No. 118/2026",
  filename: "Writ Petition 2026-12-23.pdf",
  created_at: "2026-12-23T10:00:00Z",
  model_label: "Gemini 2.5 Flash Lite",
  input_files: ["Impugned order.pdf"],
  excerpt: "IN THE SUPREME COURT OF INDIA…",
};

function useHandlers(sent: unknown[], searches: string[]) {
  server.use(
    http.get(`${API}/writ-petition-prompts`, () => HttpResponse.json(PROMPTS)),
    http.get(`${API}/lawyers`, () => HttpResponse.json([])),
    http.get(`${API}/cases/c1/folders`, () =>
      HttpResponse.json([
        { name: "orders", label: "Orders", is_built_in: true },
        { name: "writ-petition", label: "Writ Petition", is_built_in: true },
      ]),
    ),
    http.get(`${API}/cases/c1/document-embeddings`, () =>
      HttpResponse.json({
        items: [
          {
            category: "orders",
            filename: "Impugned order.pdf",
            status: "not_cleaned",
            chunk_count: 0,
            embedded_at: null,
          },
          {
            category: "writ-petition",
            filename: "Old petition.pdf",
            status: "pending",
            chunk_count: 0,
            embedded_at: null,
          },
        ],
        embedded_count: 0,
        not_cleaned_count: 1,
        pending_count: 1,
        total_count: 2,
      }),
    ),
    http.get(`${API}/cases/c1/jobs`, () => HttpResponse.json({ items: [] })),
    http.get(`${API}/cases/c1/writ-petitions`, ({ request }) => {
      const query = new URL(request.url).searchParams.get("q") ?? "";
      searches.push(query);
      return HttpResponse.json(query === "zebra" ? [] : [PETITION]);
    }),
    http.post(`${API}/cases/c1/writ-petitions`, async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(
        {
          id: "job1",
          type: "draft_writ_petition",
          status: "queued",
          progress: { step: 0, total: 3, label: "" },
          result: null,
          error: null,
          created_at: "",
          updated_at: "",
        },
        { status: 202 },
      );
    }),
  );
}

function renderAt(path: string) {
  renderWithClient(
    <SnackbarProvider>
      <PreferencesProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/writ-petition" element={<NewWritPetitionPage />} />
            <Route element={<Outlet context={CASE} />}>
              <Route path="/cases/c1/writ-petitions" element={<CaseWritPetitionPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </PreferencesProvider>
    </SnackbarProvider>,
  );
}

describe("New Writ Petition", () => {
  it("opens in New case mode with the case form, input files and every section's editable prompt", async () => {
    useHandlers([], []);
    renderAt("/writ-petition");
    expect(await screen.findByRole("radio", { name: "New Writ" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("textbox", { name: /Case Number/ })).not.toBeInTheDocument();
    const petitioners = screen.getByRole("table", { name: "Petitioners and their details" });
    for (const label of [
      "Name",
      "Parentage/Designation",
      "Police Station",
      "District",
      "PIN Code",
      "Email ID",
    ])
      expect(
        within(petitioners).getByRole("textbox", { name: `${label} (Petitioner No. 1)` }),
      ).toBeInTheDocument();
    expect(
      within(petitioners).getByRole("combobox", { name: "State (Petitioner No. 1)" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Respondents and their details" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add petitioner" }));
    expect(within(petitioners).getByRole("row", { name: "Petitioner No. 2" })).toBeInTheDocument();
    expect(await screen.findByText("1. Cause Title")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: "Role" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Create Petition" })).toHaveAttribute("aria-disabled", "true"); // no input PDFs yet
  });

  it("for a case: ticks inputs, sends the edited prompt, and searches the case's petitions", async () => {
    const sent: unknown[] = [];
    const searches: string[] = [];
    useHandlers(sent, searches);
    renderAt("/cases/c1/writ-petitions");
    const inputs = await screen.findByRole("list", { name: "Input documents" });
    expect(within(inputs).getByText("Old petition.pdf")).toBeInTheDocument(); // any folder can be an input
    await userEvent.click(within(inputs).getByRole("checkbox", { name: "Impugned order.pdf" }));
    await screen.findByText("2. Synopsis");
    const rules = screen.getAllByRole("textbox", { name: "Strict Rules" })[1] as HTMLElement;
    await userEvent.clear(rules);
    await userEvent.type(rules, "My own rule.");
    await userEvent.click(screen.getByRole("checkbox", { name: "Include Cause Title" })); // leave it out
    await userEvent.click(screen.getByRole("button", { name: "Create Petition" }));
    await expect.poll(() => sent.length).toBe(1);
    const body = sent[0] as {
      inputs: unknown;
      sections: { key: string; rules: string }[];
      is_scanning: boolean;
    };
    expect(body.inputs).toEqual([{ category: "orders", filename: "Impugned order.pdf" }]);
    expect(body.sections).toEqual([expect.objectContaining({ key: "synopsis", rules: "My own rule." })]);
    expect(body.is_scanning).toBe(true);

    expect(await screen.findByText(PETITION.title)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search writ petitions" }), "zebra");
    expect(await screen.findByText(/No writ petition has/)).toBeInTheDocument();
    expect(searches).toContain("zebra");
  });
});
