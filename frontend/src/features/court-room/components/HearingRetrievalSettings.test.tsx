import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { renderWithClient } from "@/test/render";
import { useAiModel } from "../useAiModel";
import type { RetrievalSettings } from "../types";
import { HearingRetrievalSettings } from "./HearingRetrievalSettings";

const SAVED: RetrievalSettings = {
  material_mode: "search",
  chunk_count: 8,
  search_type: "similarity",
  mmr_variety: 0.5,
  rerank_model_id: null,
  max_output_tokens: 0,
  document_source: "cleaned",
};

/** Elsewhere on the page: an AI box following the same choice. */
function AiCaption() {
  const aiModel = useAiModel();
  return <p>{`Uses ${aiModel.modelLabel} · ${aiModel.thinking.label}`}</p>;
}

describe("HearingRetrievalSettings", () => {
  it("chooses the AI model and thinking for every AI action in the hearing", async () => {
    localStorage.clear();
    const save = vi.fn((settings: RetrievalSettings) => Promise.resolve(settings));
    renderWithClient(
      <PreferencesProvider>
        <HearingRetrievalSettings saved={SAVED} save={save} onSaved={vi.fn()} isOpen onClose={vi.fn()} />
        <AiCaption />
      </PreferencesProvider>,
    );
    const panel = screen.getByRole("dialog", { name: "Settings" });
    expect(await within(panel).findByText(/Gemini 2.5 Flash Lite · thinking Default/)).toBeInTheDocument();
    const model = await within(panel).findByRole("combobox", { name: "AI model" });
    await vi.waitFor(() => expect(model).toHaveValue("gemini-2.5-flash-lite"));
    const thinking = within(panel).getByRole("combobox", { name: "Thinking" });
    expect(thinking).toHaveValue("");
    expect(screen.getByText("Uses Gemini 2.5 Flash Lite · Default")).toBeInTheDocument();

    await userEvent.selectOptions(thinking, "Medium");
    expect(screen.getByText("Uses Gemini 2.5 Flash Lite · Medium")).toBeInTheDocument(); // followed at once
    expect(localStorage.getItem("judiciary.court_thinking")).toBe("Medium");
    expect(within(panel).getByText(/Gemini 2.5 Flash Lite · thinking Medium/)).toBeInTheDocument(); // the summary
    // Never sent before the settings have loaded (0 chunks, 0 tokens), nor the same one twice.
    await new Promise((resolve) => setTimeout(resolve, 800));
    for (const [settings] of save.mock.calls) {
      expect(settings.chunk_count).toBeGreaterThan(0);
      expect(settings.max_output_tokens).toBeGreaterThan(0);
    }
    expect(save.mock.calls.length).toBeLessThanOrEqual(1);
  });
});
