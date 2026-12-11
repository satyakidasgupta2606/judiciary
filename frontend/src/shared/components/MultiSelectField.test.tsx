import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { MultiSelectField } from "./MultiSelectField";

const FOLDERS = [
  { value: "acts", label: "Acts" },
  { value: "constitution", label: "Constitution" },
  { value: "affidavit", label: "Affidavit" },
  { value: "writ-petition", label: "Writ Petition" },
];

function Harness({ initial }: { initial: string[] }) {
  const [selected, setSelected] = useState(initial);
  return (
    <>
      <MultiSelectField
        label="Search these document folders for context"
        options={FOLDERS}
        selected={selected}
        onChange={setSelected}
        error={selected.length ? null : "Select at least one folder to ask a question."}
      />
      <output aria-label="Chosen">{selected.join(",")}</output>
    </>
  );
}

const chosen = () => screen.getByRole("status", { name: "Chosen" }).textContent;
const combobox = () => screen.getByRole("combobox", { name: "Search these document folders for context" });

describe("MultiSelectField", () => {
  it("shows chosen folders as chips and lists Select all plus the rest", async () => {
    render(<Harness initial={["acts", "constitution"]} />);
    expect(screen.getByRole("button", { name: "Remove Acts" })).toBeInTheDocument();

    await userEvent.click(combobox());
    expect(combobox()).toHaveAttribute("aria-expanded", "true");
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Select all", "Affidavit", "Writ Petition"]);

    await userEvent.click(screen.getByRole("option", { name: "Writ Petition" }));
    expect(chosen()).toBe("acts,constitution,writ-petition"); // kept in folder order
  });

  it("selects all, removes one chip, and clears all", async () => {
    render(<Harness initial={["acts"]} />);
    await userEvent.click(combobox());
    await userEvent.click(screen.getByRole("option", { name: "Select all" }));
    expect(chosen()).toBe("acts,constitution,affidavit,writ-petition");
    expect(screen.getByText("Everything is selected.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove Constitution" }));
    expect(chosen()).toBe("acts,affidavit,writ-petition");

    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(chosen()).toBe("");
    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one folder");
  });

  it("works from the keyboard: type to filter, arrows and Enter to pick, Backspace and Escape", async () => {
    render(<Harness initial={["acts"]} />);
    combobox().focus();
    await userEvent.keyboard("writ");
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Writ Petition"]);
    await userEvent.keyboard("{Enter}");
    expect(chosen()).toBe("acts,writ-petition");
    expect(combobox()).toHaveValue("");

    await userEvent.keyboard("{ArrowDown}{Enter}"); // from "Select all" down to Constitution
    expect(chosen()).toBe("acts,constitution,writ-petition");

    await userEvent.keyboard("{Backspace}");
    expect(chosen()).toBe("acts,constitution");

    await userEvent.keyboard("{Escape}");
    expect(combobox()).toHaveAttribute("aria-expanded", "false");
  });

  it("closes when clicking elsewhere", async () => {
    render(
      <>
        <Harness initial={[]} />
        <button type="button">Elsewhere</button>
      </>,
    );
    await userEvent.click(combobox());
    expect(combobox()).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(combobox()).toHaveAttribute("aria-expanded", "false");
  });

  it("removing a chip keeps focus in the box without opening the list", async () => {
    render(<Harness initial={["acts", "affidavit"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove Acts" }));
    const box = screen.getByRole("combobox");
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-expanded", "false");
  });
});
