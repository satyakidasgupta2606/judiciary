import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { WitnessPage } from "@/features/witness-link/components/WitnessPage";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { CourtRoomHearing, CrossExam } from "../types";
import { CrossExamStartDialog } from "./CrossExamStartDialog";

const LINK = "Ab3dEfGh1jKlMnOpQrStUv.secretsecretsecretsecret";
const EXAM: CrossExam = {
  id: "e1",
  witness_id: "w1",
  witness_name: "Sita Devi",
  examiner_name: "Rakesh Dwivedi",
  examiner_side: "respondent",
  started_at: "2026-12-23T05:00:00Z",
  ended_at: null,
  witness_link_token: LINK,
};
const HEARING = {
  hearing: { id: "h1", case_id: "c1" },
  petitioner_advocates: ["Prashant Bhushan"],
  respondent_advocates: ["Rakesh Dwivedi"],
  cross_exam: null,
} as unknown as CourtRoomHearing;

const question = {
  id: "q1",
  author_name: "Rakesh Dwivedi",
  author_side: "respondent",
  text: "Were you at the booth on 4 March?",
  created_at: "2026-12-23T05:01:00Z",
  kind: "cross_question",
  exam_id: "e1",
  witness_name: "Sita Devi",
  has_audio: false,
  is_ai: true,
  status: "made",
  model_label: "Gemini",
  error: null,
  sources: [],
  has_prompt: true,
};

describe("Cross Exam", () => {
  it("the Lead Judge picks a witness and an advocate, starts it and gets the witness's link", async () => {
    let sent: unknown = null;
    server.use(
      http.get(`${API}/cases/c1/witnesses`, () =>
        HttpResponse.json([{ id: "w1", name: "Sita Devi", hearings: [] }]),
      ),
      http.post(`${API}/court-room/hearings/h1/cross-exam`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(EXAM);
      }),
    );
    let opened = 0;
    const { queryClient } = renderWithClient(
      <CrossExamStartDialog hearing={HEARING} onClose={() => undefined} onOpenWindow={() => (opened += 1)} />,
    );
    queryClient.setQueryData(["court-room", "hearing", "h1"], HEARING);
    const dialog = await screen.findByRole("dialog", { name: "Cross Exam" });
    const start = within(dialog).getByRole("button", { name: "Start Cross Exam" });
    expect(start).toBeDisabled();
    await userEvent.selectOptions(await within(dialog).findByLabelText("Witness"), "w1");
    const examiner = within(dialog).getByLabelText("Cross-examined by");
    expect(within(examiner).getByRole("group", { name: "Respondent's advocates" })).toBeInTheDocument();
    await userEvent.selectOptions(examiner, "Rakesh Dwivedi");
    await userEvent.click(start);
    await expect.poll(() => sent).toEqual({ witness_id: "w1", examiner_name: "Rakesh Dwivedi" });
    expect(opened).toBe(1); // the cross-examination pop-up opens
  });

  it("the witness sees the questions by their link and answers in their own words", async () => {
    let answer: unknown = null;
    const items: unknown[] = [question];
    server.use(
      http.get(`${API}/witness/${LINK}`, () =>
        HttpResponse.json({
          case_no: "WP(C) 640/2025",
          court: "Supreme Court",
          court_no: "1",
          witness_name: "Sita Devi",
          examiner_name: "Rakesh Dwivedi",
          examiner_side: "respondent",
          is_running: true,
          items,
        }),
      ),
      http.get(
        `${API}/witness/${LINK}/events`,
        () => new HttpResponse("", { headers: { "Content-Type": "text/event-stream" } }),
      ),
      http.post(`${API}/witness/${LINK}/answers`, async ({ request }) => {
        answer = await request.json();
        items.push({
          ...question,
          id: "a1",
          kind: "cross_answer",
          author_name: "Sita Devi",
          author_side: "witness",
          is_ai: false,
          text: "Yes, I was.",
        });
        return HttpResponse.json({
          case_no: "WP(C) 640/2025",
          court: "",
          court_no: "",
          witness_name: "Sita Devi",
          examiner_name: "Rakesh Dwivedi",
          examiner_side: "respondent",
          is_running: true,
          items,
        });
      }),
    );
    const router = createMemoryRouter([{ path: "/witness/:token", element: <WitnessPage /> }], {
      initialEntries: [`/witness/${LINK}`],
    });
    renderWithClient(<RouterProvider router={router} />);
    const log = await screen.findByRole("log", { name: "Questions and answers" });
    expect(within(log).getByText("Were you at the booth on 4 March?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^AI|with AI|Ask with/ })).not.toBeInTheDocument(); // no AI for a witness
    await userEvent.type(screen.getByLabelText("Your answer"), "Yes, I was.");
    await userEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await expect.poll(() => (answer as { text?: string } | null)?.text).toBe("Yes, I was.");
    expect(await within(log).findByText("Yes, I was.")).toBeInTheDocument();
  });
});
