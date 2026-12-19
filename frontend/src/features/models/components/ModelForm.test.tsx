import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { getLocalToday } from "../dates";
import { ModelForm } from "./ModelForm";

function renderForm() {
  const onSubmit = vi.fn();
  render(<ModelForm submitLabel="Add Model" isSaving={false} error={null} onSubmit={onSubmit} />);
  return onSubmit;
}

async function fillLine(index: number, values: [string, string, string, string]) {
  const line = screen.getByRole("group", { name: `Pricing line ${index}` });
  const fields = ["Input Price (US$)", "Input Token Limit", "Output Price (US$)", "Output Token Limit"];
  for (const [position, name] of fields.entries()) {
    const input = within(line).getByRole("spinbutton", { name });
    await userEvent.clear(input);
    await userEvent.type(input, values[position] ?? "");
  }
  return line;
}

describe("ModelForm", () => {
  it("asks a Live Voice model for its text, audio and image/video prices and sends them", async () => {
    const onSubmit = renderForm();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Model Type" }), "live_voice");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reasoning Model" }), "no");
    await userEvent.type(screen.getByRole("textbox", { name: "Model Id" }), "google_genai:gemini-live-1");
    await userEvent.type(screen.getByRole("textbox", { name: "Display Name" }), "Gemini Live 1");
    const line = screen.getByRole("group", { name: "Pricing line 1" });
    const values: [string, string][] = [
      ["Text in (US$)", "0.75"],
      ["Audio in (US$)", "3"],
      ["Image/video in (US$)", "1"],
      ["Input Token Limit", "131072"],
      ["Text out (US$)", "4.5"],
      ["Audio out (US$)", "12"],
      ["Output Token Limit", "65536"],
    ];
    for (const [name, value] of values)
      await userEvent.type(within(line).getByRole("spinbutton", { name }), value);
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        model_type: "live_voice",
        pricing: [
          {
            effective_date: getLocalToday(),
            input_usd_per_million_tokens: 0.75,
            input_audio_usd_per_million_tokens: 3,
            input_video_usd_per_million_tokens: 1,
            input_token_limit: 131072,
            output_usd_per_million_tokens: 4.5,
            output_audio_usd_per_million_tokens: 12,
            output_token_limit: 65536,
          },
        ],
      }),
    );
  });

  it("explains what is missing when Add Model is pressed on an empty form", async () => {
    const onSubmit = renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));
    expect(screen.getByText("Choose Yes or No.")).toBeInTheDocument();
    expect(
      screen.getByText("Use provider:model-name, e.g. google_genai:gemini-2.5-pro."),
    ).toBeInTheDocument();
    expect(screen.getByText("Line 1: Fill in every field of this line.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the model with every pricing line when the form is complete", async () => {
    const onSubmit = renderForm();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reasoning Model" }), "yes");
    await userEvent.type(screen.getByRole("textbox", { name: "Model Id" }), "openai:gpt-5-mini");
    await userEvent.type(screen.getByRole("textbox", { name: "Display Name" }), "GPT-5 mini");
    await fillLine(1, ["0.25", "400000", "2", "128000"]);
    await userEvent.click(screen.getByRole("button", { name: "Add Line Item" }));
    const second = await fillLine(2, ["0.3", "400000", "2.5", "128000"]);
    await userEvent.type(within(second).getByLabelText("Effective Date"), "01/01/2099");
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));

    expect(onSubmit).toHaveBeenCalledWith({
      model_type: "chat",
      is_reasoning_model: true,
      provider_model_id: "openai:gpt-5-mini",
      label: "GPT-5 mini",
      is_enabled: true,
      billing: "per_token",
      search_pricing: [],
      pricing: [
        expect.objectContaining({ input_usd_per_million_tokens: 0.25, effective_date: getLocalToday() }),
        expect.objectContaining({ output_usd_per_million_tokens: 2.5, effective_date: "2099-01-01" }),
      ],
    });
  });

  it("refuses a schedule with no line dated today or earlier", async () => {
    const onSubmit = renderForm();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reasoning Model" }), "no");
    await userEvent.type(screen.getByRole("textbox", { name: "Model Id" }), "openai:gpt-4.1");
    await userEvent.type(screen.getByRole("textbox", { name: "Display Name" }), "GPT-4.1");
    const line = await fillLine(1, ["2", "1000000", "8", "32768"]);
    const date = within(line).getByLabelText("Effective Date");
    await userEvent.clear(date);
    await userEvent.type(date, "01/01/2099");
    const remove = screen.getByRole("button", { name: "Remove pricing line 1" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveAccessibleDescription("A schedule needs at least one line.");
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));
    expect(screen.getByText("At least one line must be dated today or earlier.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows Billing for a Rank model and sends per-search lines when Per search is chosen", async () => {
    const onSubmit = vi.fn();
    render(<ModelForm isSaving={false} error={null} submitLabel="Add Model" onSubmit={onSubmit} />);
    expect(screen.queryByRole("combobox", { name: "Billing" })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Model Type" }), "rerank");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Billing" }), "per_search");
    expect(screen.queryByRole("spinbutton", { name: "Input Price (US$)" })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Reasoning Model/ }), "no");
    await userEvent.type(screen.getByRole("textbox", { name: /Model Id/ }), "cohere:rerank-v3.5");
    await userEvent.type(screen.getByRole("textbox", { name: /Display Name/ }), "Cohere Rerank 3.5");
    await userEvent.type(screen.getByRole("spinbutton", { name: "Price (US$)" }), "2");
    await userEvent.type(screen.getByRole("spinbutton", { name: "Per searches" }), "1000");
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        model_type: "rerank",
        billing: "per_search",
        pricing: [],
        search_pricing: [{ price_usd: 2, search_count: 1000, effective_date: getLocalToday() }],
      }),
    );
  });

  it("accepts an output price and limit of 0 when the model type is Embed", async () => {
    const onSubmit = vi.fn();
    render(<ModelForm isSaving={false} error={null} submitLabel="Add Model" onSubmit={onSubmit} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Model Type" }), "embed");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Reasoning Model/ }), "no");
    await userEvent.type(
      screen.getByRole("textbox", { name: /Model Id/ }),
      "google_genai:gemini-embedding-001",
    );
    await userEvent.type(screen.getByRole("textbox", { name: /Display Name/ }), "Gemini Embedding");
    for (const [name, value] of [
      ["Input Price (US$)", "0.15"],
      ["Input Token Limit", "2048"],
      ["Output Price (US$)", "0"],
      ["Output Token Limit", "0"],
    ] as const) {
      await userEvent.type(screen.getByRole("spinbutton", { name }), value);
    }
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        model_type: "embed",
        pricing: [expect.objectContaining({ output_usd_per_million_tokens: 0, output_token_limit: 0 })],
      }),
    );
  });

  it("refuses an output limit of 0 when the model type is Model", async () => {
    const onSubmit = vi.fn();
    render(<ModelForm isSaving={false} error={null} submitLabel="Add Model" onSubmit={onSubmit} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Reasoning Model/ }), "no");
    await userEvent.type(screen.getByRole("textbox", { name: /Model Id/ }), "openai:gpt-4.1");
    await userEvent.type(screen.getByRole("textbox", { name: /Display Name/ }), "GPT-4.1");
    for (const [name, value] of [
      ["Input Price (US$)", "2"],
      ["Input Token Limit", "1000"],
      ["Output Price (US$)", "8"],
      ["Output Token Limit", "0"],
    ] as const) {
      await userEvent.type(screen.getByRole("spinbutton", { name }), value);
    }
    await userEvent.click(screen.getByRole("button", { name: "Add Model" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/whole numbers of 1 or more/)).toBeInTheDocument();
  });
});
