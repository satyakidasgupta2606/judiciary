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
      "How many candidate chunks to retrieve from EACH selected category's own index. Higher number of chunks, more token used",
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

  it("shows a setting's explanation on hover, keyboard focus and tap, and hides it with Esc", async () => {
    renderForm();
    const chunkHelp = await screen.findByRole("button", { name: "About Chunks pulled per Query" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await userEvent.hover(chunkHelp);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "How many candidate chunks to retrieve from EACH selected category's own index. Higher number of chunks, more token used",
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
    expect(await screen.findByText("8 chunks · Similarity only · 2,048 tokens")).toBeInTheDocument();

    const select = await screen.findByRole("combobox", { name: "Rank passages with" });
    await screen.findByText("Gemini 2.5 Flash Lite");
    await userEvent.selectOptions(select, "gemini-2.5-flash-lite-rank");
    expect(screen.getByText("8 chunks · Gemini 2.5 Flash Lite · 2,048 tokens")).toBeInTheDocument();
  });

  it("leaves the chunks out on Analyze Judgement, which doesn't use them", async () => {
    localStorage.clear();
    renderWithClient(
      <PreferencesProvider>
        <RetrievalSummary hasChunkCount={false} />
      </PreferencesProvider>,
    );
    expect(await screen.findByText("Similarity only · 2,048 tokens")).toBeInTheDocument();
    expect(screen.queryByText(/chunks/)).not.toBeInTheDocument();
  });
});
