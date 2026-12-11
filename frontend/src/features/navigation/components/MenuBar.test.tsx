import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { createTestQueryClient, renderWithClient } from "@/test/render";
import { userKeys } from "@/features/users/hooks";
import { MenuBar } from "./MenuBar";

function renderMenuBar(isAdmin: boolean, path = "/cases/c1/documents") {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(userKeys.me, {
    id: "u1",
    email: "a@court.in",
    is_admin: isAdmin,
  });
  return renderWithClient(
    <MemoryRouter initialEntries={[path]}>
      <MenuBar />
    </MemoryRouter>,
    queryClient,
  );
}

describe("MenuBar", () => {
  it("links the case sections to the current case and marks the open one", () => {
    renderMenuBar(true);
    expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/cases/c1/documents");
    expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Ask AI" })).toHaveAttribute("href", "/cases/c1/assistant");
    expect(screen.getByRole("link", { name: "Payment" })).toHaveAttribute("href", "/payment");
    expect(screen.getByRole("link", { name: "Roster" })).toHaveAttribute("href", "/roster");
    expect(screen.getByRole("link", { name: "Court Room" })).toHaveAttribute("href", "/court-room");
  });

  it("shows Add Model, Update Model, Thinking Levels and Charges to admins only", async () => {
    renderMenuBar(false);
    await userEvent.click(screen.getByRole("button", { name: "Master" }));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toEqual(["Embed/Manage", "Profile"]);
  });

  it("lists every Master item for an admin", async () => {
    renderMenuBar(true);
    await userEvent.click(screen.getByRole("button", { name: "Master" }));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toEqual([
      "Embed/Manage",
      "Add Model",
      "Update Model",
      "Thinking Levels",
      "Charges",
      "Advocates",
      "Judges",
      "States",
      "Profile",
    ]);
  });
});
