import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { FiledByFields, type FiledBy } from "./FiledByFields";

function Harness({ onValue }: { onValue: (value: FiledBy) => void }) {
  const [value, setValue] = useState<FiledBy>(null);
  return (
    <FiledByFields
      petitioners={["ADR", "PUCL"]}
      respondents={["Election Commission of India"]}
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

describe("FiledByFields", () => {
  it("takes names from one side only: choosing a petitioner disables the respondents", async () => {
    const values: FiledBy[] = [];
    renderWithClient(<Harness onValue={(value) => values.push(value)} />);
    const petitioners = screen.getByRole("combobox", { name: "Filed by petitioner(s)" });
    const respondents = screen.getByRole("combobox", { name: "Filed by respondent(s)" });
    expect(petitioners).toBeEnabled();
    expect(respondents).toBeEnabled();

    await userEvent.click(petitioners);
    await userEvent.click(screen.getByRole("option", { name: "PUCL" }));
    expect(values.at(-1)).toEqual({ side: "petitioner", names: ["PUCL"] });
    expect(screen.getByRole("combobox", { name: "Filed by respondent(s)" })).toBeDisabled();
    expect(screen.getByText(/Clear the petitioners to choose respondents/)).toBeInTheDocument();
  });
});
