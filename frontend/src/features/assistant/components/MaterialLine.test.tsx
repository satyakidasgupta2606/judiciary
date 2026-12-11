import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { MaterialLine } from "./MaterialLine";

function useMaterial(total: number, automatic: "all" | "search", summaries = 0, unsummarized = 3) {
  server.use(
    http.get(`${API}/cases/c1/turns/material`, ({ request }) => {
      expect(new URL(request.url).searchParams.getAll("categories")).toEqual(["orders", "petition"]);
      return HttpResponse.json({
        total_chars: total,
        document_count: 3,
        uncounted_count: 0,
        automatic_sends: automatic,
        send_all_under_chars: 25_000,
        send_all_max_chars: 60_000,
        summary_count: summaries,
        unsummarized_count: unsummarized,
      });
    }),
  );
}

const renderLine = () =>
  renderWithClient(
    <PreferencesProvider>
      <MaterialLine caseId="c1" categories={["orders", "petition"]} />
    </PreferencesProvider>,
  );

describe("MaterialLine", () => {
  it("says Automatic will send small material whole", async () => {
    localStorage.clear();
    useMaterial(24_274, "all");
    renderLine();
    expect(
      await screen.findByText(
        "Material: 24,274 characters in 3 documents — sending everything, chosen automatically as it's under 25,000.",
      ),
    ).toBeInTheDocument();
  });

  it("says Automatic will search large material", async () => {
    localStorage.clear();
    useMaterial(90_000, "search");
    renderLine();
    expect(
      await screen.findByText(/searching for the relevant parts, chosen automatically/),
    ).toBeInTheDocument();
  });

  it("says how many saved summaries will be searched, and how many documents have none", async () => {
    localStorage.setItem("judiciary.material_mode", "summaries");
    useMaterial(90_000, "search", 2, 1);
    renderLine();
    expect(
      await screen.findByText(
        /searching 2 saved summaries for the relevant parts; 1 without one won't be searched/,
      ),
    ).toBeInTheDocument();
  });

  it("treats a stored Send everything (dropped) as Automatic", async () => {
    localStorage.setItem("judiciary.material_mode", "all");
    useMaterial(24_274, "all");
    renderLine();
    expect(await screen.findByText(/chosen automatically/)).toBeInTheDocument();
  });
});
