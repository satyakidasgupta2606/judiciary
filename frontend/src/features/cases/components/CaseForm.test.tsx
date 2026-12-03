import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { CaseForm } from "./CaseForm";

describe("CaseForm", () => {
  it("shows accessible errors when required fields are empty", async () => {
    renderWithClient(<CaseForm onSaved={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Create case" }));
    expect(screen.getByRole("textbox", { name: "Case Number" })).toHaveAccessibleDescription(
      /Case Number is required/,
    );
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toContain(
      "Short Case Name is required.",
    );
  });

  it("creates a case with one key issue per line when the form is valid", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API}/cases`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: "wp-1-2025", case_number: "WP 1/2025" }, { status: 201 });
      }),
    );
    const onSaved = vi.fn();
    renderWithClient(<CaseForm onSaved={onSaved} />);
    await screen.findByRole("option", { name: "High Court" });
    await userEvent.type(screen.getByRole("textbox", { name: "Case Number" }), "WP 1/2025");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Court" }), "High Court");
    await userEvent.type(screen.getByRole("textbox", { name: "Short Case Name" }), "ABC");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Key Issues" }),
      "First issue{enter}{enter}Second issue",
    );
    await userEvent.click(screen.getByRole("button", { name: "Create case" }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(body).toMatchObject({
      case_number: "WP 1/2025",
      court: "High Court",
      short_case_name: "ABC",
      key_issues: ["First issue", "Second issue"],
    });
  });

  it("shows the server's message when the case already exists", async () => {
    server.use(
      http.post(`${API}/cases`, () =>
        HttpResponse.json(
          { code: "case_exists", message: "Case 'X' already exists. Open it to edit it." },
          { status: 409 },
        ),
      ),
    );
    renderWithClient(<CaseForm onSaved={vi.fn()} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Case Number" }), "X");
    await userEvent.type(screen.getByRole("textbox", { name: "Short Case Name" }), "X");
    await userEvent.click(screen.getByRole("button", { name: "Create case" }));
    expect(await screen.findByText("Case 'X' already exists. Open it to edit it.")).toBeInTheDocument();
  });

  it("sends no case number when an existing case is updated", async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.put(`${API}/cases/c1`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: "c1", case_number: "C/1" });
      }),
    );
    const existingCase = {
      id: "c1",
      case_number: "C/1",
      court: "High Court",
      short_case_name: "ABC",
    };
    renderWithClient(<CaseForm existingCase={existingCase as never} onSaved={vi.fn()} />);
    expect(screen.getByRole("textbox", { name: "Case Number" })).toHaveAttribute("readonly");
    await userEvent.click(screen.getByRole("button", { name: "Save case details" }));
    await vi.waitFor(() => expect(body).toHaveProperty("short_case_name", "ABC"));
    expect(body).not.toHaveProperty("case_number");
  });
});
