import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

describe("Dialog", () => {
  it("closes only itself when a dialog opened inside it closes", () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <Dialog isOpen title="Court Room" onClose={closeOuter}>
        <Dialog isOpen title="Prompt sent to the model" onClose={closeInner}>
          The prompt
        </Dialog>
      </Dialog>,
    );
    const [outer, inner] = screen.getAllByRole("dialog", { hidden: true });
    if (!outer || !inner) throw new Error("Both dialogs should render");

    fireEvent(inner, new Event("close")); // the inner one closed (its Close button)
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();

    fireEvent(inner, new Event("cancel", { cancelable: true })); // Escape in the inner one
    expect(closeInner).toHaveBeenCalledTimes(2);
    expect(closeOuter).not.toHaveBeenCalled();

    fireEvent(outer, new Event("close")); // the outer one's own close still counts
    expect(closeOuter).toHaveBeenCalledTimes(1);
  });
});
