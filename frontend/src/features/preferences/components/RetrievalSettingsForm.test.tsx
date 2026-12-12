import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { usePreferences } from "../hooks";
import { PreferencesProvider } from "./PreferencesProvider";
import { RetrievalSettingsForm, RetrievalSummary } from "./RetrievalSettingsForm";

function Chosen() {
  const { chunkCount, rerankModelId, maxOutputTokens } = usePreferences();
  return <p data-testid="chosen">{`${chunkCount}|${rerankModelId ?? "similarity"}|${maxOutputTokens}`}</p>;
}

function renderForm(hasChunkCount = true) {
  renderWithClient(
    <PreferencesProvider>
      <RetrievalSettingsForm hasChunkCount={hasChunkCount} />
      <Chosen />
    </PreferencesProvider>,
  );
}

describe("RetrievalSettingsForm", () => {
  it("shows the defaults and marks a Rank model without its key unavailable when it opens", async () => {
    renderForm();
    const select = await screen.findByRole("combobox", { name: "Rank passages with" });
    await screen.findByText("Gemini 2.5 Flash Lite");
    const cohere = within(select).getByRole("option", { name: "Cohere Rerank 3.5 — unavailable" });
    expect(cohere).toBeDisabled();
    expect(
      screen.getByText(/Cohere Rerank 3\.5: COHERE_API_KEY is not set on the server/),
    ).toBeInTheDocument();
    expect(screen.getByText("Uses the search order as-is. Fastest, no extra cost.")).toBeInTheDocument();
    expect(screen.getByTestId("chosen")).toHaveTextContent("8|similarity|2048");
    // Screen readers hear the (?) text with the slider; there's no caution line under it.
    expect(screen.getByRole("slider", { name: "Chunks pulled per Query" })).toHaveAccessibleDescription(
      "How many chunks go with the question, in total across all selected folders (not per folder). More chunks, more tokens used.",
    );
  });

  it("remembers the chosen Rank model and slider values when they change", async () => {
    renderForm();
    const select = await screen.findByRole("combobox", { name: "Rank passages with" });
    await screen.findByText("Gemini 2.5 Flash Lite");
    await userEvent.selectOptions(select, "gemini-2.5-flash-lite-rank");
    expect(screen.getByText(/grades every passage found and keeps the best/)).toBeInTheDocument();
    const chunks = screen.getByRole("slider", { name: "Chunks pulled per Query" });
    fireEvent.change(chunks, { target: { value: "10" } }); // jsdom has no range keyboard support
    expect(screen.getByTestId("chosen")).toHaveTextContent("10|gemini-2.5-flash-lite-rank|2048");
    expect(localStorage.getItem("judiciary.rerank_model_id")).toBe("gemini-2.5-flash-lite-rank");
    expect(localStorage.getItem("judiciary.chunk_count")).toBe("10");
  });

  it("chooses the material sent with each question, and remembers it", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary />
        <RetrievalSettingsForm />
      </PreferencesProvider>,
    );
    const material = await screen.findByRole("combobox", { name: "Material sent with each question" });
    expect(material).toHaveValue("auto");
    expect(screen.getByText(/at most 25,000 characters/)).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /send everything/i })).not.toBeInTheDocument();
    await userEvent.selectOptions(material, "summaries");
    expect(screen.getByText(/Searches only the documents' saved summaries/)).toBeInTheDocument();
    expect(screen.getByText(/^Search summaries · 8 chunks · Similarity/)).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.material_mode")).toBe("summaries");
    await userEvent.selectOptions(material, "search");
    expect(screen.getByText(/the search can miss a passage/)).toBeInTheDocument();
  });

  it("sends whole documents (cleaned or summaries) with no search settings, except in the Court Room", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary />
        <RetrievalSettingsForm />
      </PreferencesProvider>,
    );
    const material = await screen.findByRole("combobox", { name: "Material sent with each question" });
    await userEvent.selectOptions(material, "documents");
    expect(screen.getByText(/every document of the one chosen folder is sent whole/)).toBeInTheDocument();
    const source = screen.getByRole("combobox", { name: "Send" });
    expect(source).toHaveValue("cleaned");
    for (const hidden of ["Chunks pulled per Query", "Search", "Rank passages with", "Max Token"]) {
      expect(screen.queryByText(hidden, { selector: "label, span, p" })).not.toBeInTheDocument();
    }
    await userEvent.selectOptions(source, "summaries");
    expect(screen.getByText(/Each document's saved summary/)).toBeInTheDocument();
    expect(
      screen.getByText(/Whole documents · saved summaries · groups of 100,000 characters/),
    ).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.document_source")).toBe("summaries");
  });

  it("doesn't offer whole documents in the Court Room", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSettingsForm isWholeDocumentsOffered={false} />
      </PreferencesProvider>,
    );
    const material = await screen.findByRole("combobox", { name: "Material sent with each question" });
    expect(within(material).queryByRole("option", { name: /whole documents/ })).not.toBeInTheDocument();
  });

  it("switches the search to MMR, with a Variety slider, and remembers both", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary />
        <RetrievalSettingsForm />
      </PreferencesProvider>,
    );
    const search = await screen.findByRole("combobox", { name: "Search" });
    expect(screen.queryByRole("slider", { name: "Variety" })).not.toBeInTheDocument();
    await userEvent.selectOptions(search, "mmr");
    expect(screen.getByText(/chunks close to the question but unlike each other/)).toBeInTheDocument();
    const variety = screen.getByRole("slider", { name: "Variety" });
    expect(variety).toHaveValue("50");
    fireEvent.change(variety, { target: { value: "70" } });
    expect(
      screen.getByText("Automatic · 8 chunks · MMR, variety 70% · No re-ranking · 2,048 tokens"),
    ).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.search_type")).toBe("mmr");
    expect(localStorage.getItem("judiciary.mmr_variety")).toBe("70");
  });

  it("shows a setting's explanation on hover, keyboard focus and tap, and hides it with Esc", async () => {
    renderForm();
    const chunkHelp = await screen.findByRole("button", { name: "About Chunks pulled per Query" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await userEvent.hover(chunkHelp);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "How many chunks go with the question, in total across all selected folders (not per folder). More chunks, more tokens used.",
    );
    await userEvent.unhover(chunkHelp);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    const tokenHelp = screen.getByRole("button", { name: "About Max Token" });
    act(() => tokenHelp.focus()); // keyboard users
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "For bigger output increase Max Token. However it will consume more token",
    );
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await userEvent.click(tokenHelp); // a tap on a phone (mouseenter, then click) leaves it open
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("slider", { name: "Max Token" })); // tapping elsewhere closes it
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("hides the chunk slider for Analyze Judgement, which sends a fixed number of passages", async () => {
    renderForm(false);
    expect(await screen.findByRole("combobox", { name: "Rank passages with" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Max Token" })).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: "Chunks pulled per Query" })).not.toBeInTheDocument();
  });
});

describe("RetrievalSummary", () => {
  it("shows the current settings, including the chosen ranker, in the collapsed panel's header", async () => {
    localStorage.clear(); // settings saved by the tests above
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary />
        <RetrievalSettingsForm />
      </PreferencesProvider>,
    );
    expect(
      await screen.findByText("Automatic · 8 chunks · Similarity · No re-ranking · 2,048 tokens"),
    ).toBeInTheDocument();

    const select = await screen.findByRole("combobox", { name: "Rank passages with" });
    await screen.findByText("Gemini 2.5 Flash Lite");
    await userEvent.selectOptions(select, "gemini-2.5-flash-lite-rank");
    expect(
      screen.getByText("Automatic · 8 chunks · Similarity · Gemini 2.5 Flash Lite · 2,048 tokens"),
    ).toBeInTheDocument();
  });

  it("leaves the chunks out on Analyze Judgement, which doesn't use them", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary hasChunkCount={false} />
      </PreferencesProvider>,
    );
    expect(await screen.findByText("No re-ranking · 2,048 tokens")).toBeInTheDocument();
    expect(screen.queryByText(/chunks/)).not.toBeInTheDocument();
  });

  it("keeps Analyze Judgement's Max Token apart from Ask AI's", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary />
        <RetrievalSettingsForm hasChunkCount={false} />
      </PreferencesProvider>,
    );
    fireEvent.change(await screen.findByRole("slider", { name: "Max Token" }), { target: { value: "8000" } });
    expect(localStorage.getItem("judiciary.analysis_max_output_tokens")).toBe("8000");
    expect(localStorage.getItem("judiciary.max_output_tokens")).toBeNull();
    expect(screen.getByText(/· 2,048 tokens$/)).toBeInTheDocument(); // Ask AI's summary unchanged
  });
});
