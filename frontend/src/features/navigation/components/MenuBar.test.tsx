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
  });

  it("has Today's Hearing, Previous Hearing and Witness under Court Room; Witness needs a case", async () => {
    renderMenuBar(false);
    await userEvent.click(screen.getByRole("button", { name: "Court Room" }));
    expect(screen.getByRole("menuitem", { name: "Today's Hearing" })).toHaveAttribute("href", "/court-room");
    expect(screen.getByRole("menuitem", { name: "Previous Hearing" })).toHaveAttribute(
      "href",
      "/court-room/previous",
    );
    expect(screen.getByRole("menuitem", { name: "Witness" })).toHaveAttribute("href", "/cases/c1/witnesses");
  });

  it("greys out Witness until a case is chosen", async () => {
    sessionStorage.clear();
    renderMenuBar(false, "/court-room");
    await userEvent.click(screen.getByRole("button", { name: "Court Room" }));
    expect(screen.getByRole("menuitem", { name: "Witness" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Previous Hearing" })).toHaveAttribute(
      "href",
      "/court-room/previous",
    );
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

  it("greys out the case sections until a case is chosen", async () => {
    sessionStorage.clear();
    renderMenuBar(false, "/roster");
    for (const name of ["Documents", "Ask AI"]) {
      const item = screen.getByRole("link", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).not.toHaveAttribute("href");
      expect(item).toHaveAttribute("title", "Choose a case first (Current case, at the top)");
    }
    await userEvent.click(screen.getByRole("button", { name: "Case" }));
    const items = screen.getAllByRole("menuitem");
    const disabled = items
      .filter((item) => item.getAttribute("aria-disabled") === "true")
      .map((item) => item.textContent);
    expect(disabled).toEqual(["Case Details", "Court Proceedings", "Analyze Judgement"]);
    expect(screen.getByRole("menuitem", { name: "New" })).toHaveAttribute("href", "/cases/new");
    expect(screen.getByRole("link", { name: "Roster" })).toHaveAttribute("href", "/roster");
  });
});
