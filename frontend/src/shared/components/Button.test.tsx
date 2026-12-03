import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

describe("Button", () => {
  it("stays focusable, announces the reason and ignores clicks when disabled with a reason", async () => {
    const onClick = vi.fn();
    render(
      <Button disabledReason="Type a question first." onClick={onClick}>
        Ask
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Ask" });
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription("Type a question first.");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not submit its form when disabled with a reason", async () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <Button type="submit" disabledReason="Fill in the form first.">
          Save
        </Button>
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
