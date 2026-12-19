import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { AiBriefField } from "./AiBriefField";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";

describe("AiBriefField", () => {
  it("saves the advocate's points for the AI as they type, and clears them", async () => {
    const saved: string[] = [];
    server.use(
      http.get(`${API}/join/${TOKEN}/brief`, () =>
        HttpResponse.json({ text: "Stress Rule 21A.", updated_at: null }),
      ),
      http.put(`${API}/join/${TOKEN}/brief`, async ({ request }) => {
        const { text } = (await request.json()) as { text: string };
        saved.push(text);
        return HttpResponse.json({ text: text.trim(), updated_at: "2026-12-19T11:30:00Z" });
      }),
    );
    renderWithClient(<AiBriefField token={TOKEN} />);
    const box = await screen.findByRole("textbox", { name: "Points for the AI (only you see these)" });
    await waitFor(() => expect(box).toHaveValue("Stress Rule 21A."));

    await userEvent.type(box, " ECI never accepted Aadhaar alone.");
    expect(screen.getByRole("status")).toHaveTextContent("Saving…");
    await waitFor(() => expect(saved.at(-1)).toBe("Stress Rule 21A. ECI never accepted Aadhaar alone."));
    expect(saved).toHaveLength(1); // once, after typing stops
    expect(await screen.findByText(/Saved: the AI uses these the next time/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(box).toHaveValue("");
    await waitFor(() => expect(saved.at(-1)).toBe(""));
  });
});
