import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { PromptDialog } from "./PromptDialog";

const PROMPT = {
  messages: [
    { role: "system", content: "You are a careful legal assistant." },
    { role: "human", content: "First question?" },
    { role: "ai", content: "First answer." },
    {
      role: "human",
      content: "CASE DETAILS:\nWP(C) 640/2025\n\nJUDGE'S QUERY / INSTRUCTIONS:\nSecond question?",
    },
  ],
  is_truncated: false,
};

describe("PromptDialog", () => {
  it("shows the prompt sent, part by part, the question open, and copies it", async () => {
    const user = userEvent.setup(); // provides the clipboard
    server.use(http.get(`${API}/cases/c1/turns/t1/prompt`, () => HttpResponse.json(PROMPT)));
    renderWithClient(<PromptDialog caseId="c1" turnId="t1" onClose={() => undefined} />);
    expect(await screen.findByText(/Sent in 4 parts/)).toBeInTheDocument();
    expect(screen.getByText(/Instructions to the model/)).toBeInTheDocument();
    expect(screen.getByText(/Earlier question 1 of 1/)).toBeInTheDocument();
    expect(screen.getByText(/Earlier answer 1 of 1/)).toBeInTheDocument();
    expect(screen.getByText(/Second question\?/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Copy all" }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain("### Instructions to the model\n\nYou are a careful legal assistant.");
    expect(copied).toContain("Second question?");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("explains when the prompt wasn't kept", async () => {
    server.use(
      http.get(`${API}/cases/c1/turns/old/prompt`, () =>
        HttpResponse.json(
          { code: "prompt_not_saved", message: "The prompt wasn't kept for this answer." },
          { status: 404 },
        ),
      ),
    );
    renderWithClient(<PromptDialog caseId="c1" turnId="old" onClose={() => undefined} />);
    expect(await screen.findByText(/The prompt wasn't kept/)).toBeInTheDocument();
  });
});
