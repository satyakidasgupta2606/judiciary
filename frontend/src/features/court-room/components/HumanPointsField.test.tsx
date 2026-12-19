import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { HumanPointsField } from "./HumanPointsField";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";
const MINE = "- Stress Rule 21A notices.";
const REVIEWED = `${MINE}\n- (AI) Correct yourself: Aadhaar was accepted only with one of the 11 documents.`;

describe("HumanPointsField", () => {
  it("keeps the advocate's notes, has the AI review each argument and add to them, and undoes it", async () => {
    let points = { text: MINE, updated_at: null as string | null };
    const saved: string[] = [];
    const reviews: unknown[] = [];
    server.use(
      http.get(`${API}/join/${TOKEN}/human-points`, () => HttpResponse.json(points)),
      http.put(`${API}/join/${TOKEN}/human-points`, async ({ request }) => {
        const { text } = (await request.json()) as { text: string };
        saved.push(text);
        points = { ...points, text };
        return HttpResponse.json(points);
      }),
      http.post(`${API}/join/${TOKEN}/human-points/review`, async ({ request }) => {
        reviews.push(await request.json());
        return HttpResponse.json({
          text: REVIEWED,
          updated_at: "2026-12-19T11:05:00Z",
          reviewed_at: "2026-12-19T11:05:00Z",
          previous_text: MINE,
          model_label: "Gemini 2.5 Flash Lite",
        });
      }),
    );
    const { rerender } = renderWithClient(<HumanPointsField token={TOKEN} reviewAfter={0} />);
    const box = await screen.findByRole("textbox", { name: "Points for the Human (only you see these)" });
    await waitFor(() => expect(box).toHaveValue(MINE));
    expect(screen.getByRole("checkbox", { name: "Always AI reviews" })).toBeChecked();

    // The advocate makes an argument: the AI reviews it and its points appear, marked AI.
    rerender(<HumanPointsField token={TOKEN} reviewAfter={1} />);
    await waitFor(() => expect(box).toHaveValue(REVIEWED));
    expect(reviews[0]).toMatchObject({ model_id: "gemini-2.5-flash-lite" });
    expect(screen.getByRole("status")).toHaveTextContent(
      /The AI updated these at .* \(Gemini 2.5 Flash Lite\)/,
    );

    // Undo puts the advocate's own notes back.
    await userEvent.click(screen.getByRole("button", { name: "Undo AI changes" }));
    await waitFor(() => expect(saved.at(-1)).toBe(MINE));

    // With the review turned off, a new argument leaves the notes alone.
    await userEvent.click(screen.getByRole("checkbox", { name: "Always AI reviews" }));
    rerender(<HumanPointsField token={TOKEN} reviewAfter={2} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reviews).toHaveLength(1);
    expect(localStorage.getItem("judiciary.review_my_arguments")).toBe("off");
  });
});
