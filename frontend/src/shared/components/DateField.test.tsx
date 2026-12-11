import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { DateField } from "./DateField";

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DateField label="Date of Birth" value={value} onChange={setValue} />
      <output>{value}</output>
    </>
  );
}

describe("DateField", () => {
  it("shows and takes dd/mm/yyyy, adding the slashes", async () => {
    renderWithClient(<Harness initial="1962-02-10" />);
    const field = screen.getByRole("textbox", { name: "Date of Birth" });
    expect(field).toHaveValue("10/02/1962");
    await userEvent.clear(field);
    await userEvent.type(field, "03101966");
    expect(field).toHaveValue("03/10/1966");
    expect(screen.getByRole("status")).toHaveTextContent("1966-10-03");
  });

  it("doesn't double a slash typed by hand, and keeps a half-typed date as text", async () => {
    renderWithClient(<Harness />);
    const field = screen.getByRole("textbox", { name: "Date of Birth" });
    await userEvent.type(field, "03/10/19");
    expect(field).toHaveValue("03/10/19");
    expect(screen.getByRole("status")).toHaveTextContent("03/10/19");
    await userEvent.type(field, "66");
    expect(screen.getByRole("status")).toHaveTextContent("1966-10-03");
  });

  it("has a calendar button", () => {
    renderWithClient(<Harness />);
    expect(screen.getByRole("button", { name: "Pick the Date of Birth from a calendar" })).toBeEnabled();
  });
});
