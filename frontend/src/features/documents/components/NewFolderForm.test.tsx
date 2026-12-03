import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { createTestQueryClient, renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { folderKeys } from "../hooks";
import { NewFolderForm } from "./NewFolderForm";

const BUILT_IN = [{ name: "judgement", label: "Judgement", is_built_in: true }];

describe("NewFolderForm", () => {
  it("creates the folder and adds it after the existing ones when Create is pressed", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API}/cases/c1/folders`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { name: "land-records", label: "Land Records", is_built_in: false },
          { status: 201 },
        );
      }),
    );
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(folderKeys.list("c1"), BUILT_IN);
    const onCreated = vi.fn();
    renderWithClient(
      <SnackbarProvider>
        <NewFolderForm caseId="c1" onCreated={onCreated} />
      </SnackbarProvider>,
      queryClient,
    );
    const create = screen.getByRole("button", { name: "Create" });
    // Disabled with a reason (§3.10.7): still focusable, and the reason is announced.
    expect(create).toHaveAttribute("aria-disabled", "true");
    expect(create).toHaveAccessibleDescription("Type a folder name first.");
    await userEvent.type(screen.getByLabelText("New Folder"), "Land Records");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await vi.waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ name: "land-records" })),
    );
    expect(body).toEqual({ name: "Land Records" });
    expect(queryClient.getQueryData(folderKeys.list("c1"))).toEqual([
      ...BUILT_IN,
      { name: "land-records", label: "Land Records", is_built_in: false },
    ]);
    expect(screen.getByLabelText("New Folder")).toHaveValue("");
  });

  it("shows the server's message when the folder already exists", async () => {
    server.use(
      http.post(`${API}/cases/c1/folders`, () =>
        HttpResponse.json(
          { code: "folder_exists", message: "This case already has a folder named 'acts'." },
          { status: 409 },
        ),
      ),
    );
    renderWithClient(
      <SnackbarProvider>
        <NewFolderForm caseId="c1" onCreated={vi.fn()} />
      </SnackbarProvider>,
    );
    await userEvent.type(screen.getByLabelText("New Folder"), "Acts");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("This case already has a folder named 'acts'.")).toBeInTheDocument();
  });
});
