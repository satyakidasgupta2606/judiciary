import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { MenuButton } from "./MenuButton";

const ITEMS = [
  { label: "New", icon: "add", to: "/cases/new", isActive: false },
  { label: "Case Details", icon: "article", to: "/cases/c1", isActive: true },
  { label: "Analyze Judgement", icon: "balance", to: "/cases/c1/analyses", isActive: false },
] as const;

function renderMenu() {
  return render(
    <MemoryRouter>
      <MenuButton label="Case" isActive items={[...ITEMS]} />
      <button type="button">Outside</button>
    </MemoryRouter>,
  );
}

describe("MenuButton", () => {
  it("opens with ArrowDown, moves with the arrow keys and closes with Escape", async () => {
    renderMenu();
    const button = screen.getByRole("button", { name: "Case" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    button.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(button).toHaveAttribute("aria-expanded", "true");
    await vi.waitFor(() => expect(screen.getByRole("menuitem", { name: "New" })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Case Details" })).toHaveFocus();
    expect(screen.getByRole("menuitem", { name: "Case Details" })).toHaveAttribute("aria-current", "page");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Analyze Judgement" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("closes when the user clicks outside the menu", async () => {
    renderMenu();
    await userEvent.click(screen.getByRole("button", { name: "Case" }));
    expect(screen.getByRole("menu", { name: "Case" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
