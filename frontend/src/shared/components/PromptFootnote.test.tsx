import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { HearingPromptNote } from "@/features/court-room/components/HearingPromptNote";

describe("PromptFootnote", () => {
  it("starts closed and opens to explain how the prompt is built", async () => {
    render(<HearingPromptNote />);
    const toggle = screen.getByText("How the AI's prompt is built");
    expect(screen.getByText(/the hearing so far, oldest first/)).not.toBeVisible();
    await userEvent.click(toggle);
    expect(screen.getByText(/the hearing so far, oldest first/)).toBeVisible();
  });
});
