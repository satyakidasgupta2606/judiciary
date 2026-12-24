import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { CaseLawyer, Lawyer } from "../types";
import { LawyerPicker } from "./LawyerPicker";
import { AdvocatesPage } from "./AdvocatesPage";

const NAMES = ["Gopal Sankaranarayanan", "Kapil Sibal", "Prashant Bhushan", "Rakesh Dwivedi"];

function Picker({ initial }: { initial: CaseLawyer[] }) {
  const [lawyers, setLawyers] = useState(initial);
  return (
    <>
      <LawyerPicker label="Lawyers (Petitioners)" names={NAMES} value={lawyers} onChange={setLawyers} />
      <output aria-label="Saved">{JSON.stringify(lawyers)}</output>
    </>
  );
}

const saved = () => JSON.parse(screen.getByRole("status", { name: "Saved" }).textContent) as CaseLawyer[];

describe("LawyerPicker", () => {
  it("adds lawyers as chips, offering only those not already listed, in the order added", async () => {
    render(<Picker initial={[{ name: "Kapil Sibal", is_active: true }]} />);
    const box = screen.getByRole("combobox", { name: "Lawyers (Petitioners)" });
    await userEvent.click(box);
    const list = screen.getByRole("listbox", { name: "Lawyers (Petitioners)" });
    expect(
      within(list)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Gopal Sankaranarayanan", "Prashant Bhushan", "Rakesh Dwivedi"]);
    await userEvent.click(within(list).getByRole("option", { name: "Prashant Bhushan" }));
    await userEvent.type(box, "gop");
    await userEvent.click(within(list).getByRole("option", { name: "Gopal Sankaranarayanan" }));
    expect(saved().map((lawyer) => lawyer.name)).toEqual([
      "Kapil Sibal",
      "Prashant Bhushan",
      "Gopal Sankaranarayanan",
    ]);
    expect(within(list).queryByRole("option", { name: "Prashant Bhushan" })).not.toBeInTheDocument();
  });

  it("marks a chip inactive and active again, and removes one", async () => {
    render(
      <Picker
        initial={[
          { name: "Kapil Sibal", is_active: true },
          { name: "Rakesh Dwivedi", is_active: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mark Kapil Sibal inactive" }));
    expect(saved()[0]).toEqual({ name: "Kapil Sibal", is_active: false });
    expect(screen.getByText("Kapil Sibal")).toHaveClass("line-through");
    expect(screen.getByText(/Struck-through names are inactive/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Mark Kapil Sibal active again" }));
    expect(saved()[0]?.is_active).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Remove Rakesh Dwivedi" }));
    expect(saved().map((lawyer) => lawyer.name)).toEqual(["Kapil Sibal"]);
  });

  it("keeps a name on the case that isn't in Master -> Advocates", () => {
    render(<Picker initial={[{ name: "Mr. Legacy", is_active: false }]} />);
    expect(screen.getByText("Mr. Legacy")).toHaveClass("line-through");
    expect(saved()).toEqual([{ name: "Mr. Legacy", is_active: false }]);
  });
});

describe("AdvocatesPage", () => {
  it("adds a lawyer and deletes one after confirming", async () => {
    const blank = {
      aor_code: "",
      mobile: "",
      email: "",
      address: "",
      state: "",
      pin: "",
      created_at: null,
      updated_at: null,
      has_photo: false,
      voice: "",
    };
    let lawyers: Lawyer[] = [{ ...blank, id: "kapil-sibal", name: "Kapil Sibal" }];
    server.use(
      http.get(`${API}/me`, () =>
        HttpResponse.json({
          id: "u1",
          email: "admin@example.com",
          full_name: "A",
          role: null,
          is_admin: true,
        }),
      ),
      http.get(`${API}/lawyers`, () => HttpResponse.json(lawyers)),
      http.get(`${API}/states`, () => HttpResponse.json([{ id: "delhi", name: "Delhi" }])),
      http.post(`${API}/lawyers`, async ({ request }) => {
        const { name } = (await request.json()) as { name: string };
        const added = { ...blank, id: "prashant-bhushan", name };
        lawyers = [...lawyers, added];
        return HttpResponse.json(added, { status: 201 });
      }),
      http.delete(`${API}/lawyers/:id`, ({ params }) => {
        lawyers = lawyers.filter((lawyer) => lawyer.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithClient(
      <SnackbarProvider>
        <AdvocatesPage />
      </SnackbarProvider>,
    );
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "Prashant Bhushan");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("2 advocates")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete Kapil Sibal" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("1 advocate")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Advocates" })).queryByText("Kapil Sibal"),
    ).not.toBeInTheDocument();
  });
});
