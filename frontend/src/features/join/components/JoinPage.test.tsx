import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { CourtMessage, JoinInfo } from "../api";
import { JoinPage } from "./JoinPage";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";
const INFO: JoinInfo = {
  case_no: "WP(C) 640/2025",
  case_name: "Association for Democratic Reforms v. Election Commission of India",
  court: "Supreme Court",
  court_no: "1",
  hearing_date: "2026-12-05",
  start_time: "10:30",
  case_id: "wp-c-640-2025",
  bench: ["Surya Kant", "Joymalya Bagchi"],
  lead_judge: "Surya Kant",
  petitioner_advocates: ["Prashant Bhushan"],
  respondent_advocates: ["Rakesh Dwivedi"],
  joined: [],
  ended_at: null,
  me: { name: "Rakesh Dwivedi", side: "respondent" },
  live_dictation_model_label: null,
};
const ANSWERED: CourtMessage = {
  id: "m1",
  author_name: "Prashant Bhushan",
  author_side: "petitioner",
  question: "What does Section 21 say?",
  status: "answered",
  answer: "Section 21 provides for the **revision** of electoral rolls.",
  error: "",
  model_label: "Gemini 2.5 Flash",
  sources: [{ citation_number: 1, category: "acts", filename: "RP Act.pdf" }],
  retrieval: null,
  warnings: [],
  created_at: "2026-12-05T05:00:00Z",
  answered_at: "2026-12-05T05:00:10Z",
};

function renderJoin() {
  const router = createMemoryRouter([{ path: "/join/:token", element: <JoinPage /> }], {
    initialEntries: [`/join/${TOKEN}`],
  });
  renderWithClient(<RouterProvider router={router} />);
}

function useHearing(messages: CourtMessage[], sent: unknown[]) {
  server.use(
    http.get(`${API}/join/${TOKEN}`, () => HttpResponse.json(INFO)),
    http.post(`${API}/join/${TOKEN}`, () => HttpResponse.json({ ...INFO, joined: ["Rakesh Dwivedi"] })),
    http.get(`${API}/join/${TOKEN}/messages`, () => HttpResponse.json(messages)),
    http.get(`${API}/join/${TOKEN}/arguments`, () =>
      HttpResponse.json({ items: [], ended_at: null, record_filename: null }),
    ),
    http.post(`${API}/join/${TOKEN}/messages`, async ({ request }) => {
      const body = (await request.json()) as { id: string; question: string };
      sent.push(body);
      const reply: CourtMessage = {
        ...ANSWERED,
        id: body.id,
        author_name: "Rakesh Dwivedi",
        author_side: "respondent",
        question: body.question,
        answer: "The respondent relies on Article 324.",
        retrieval: {
          material_mode: "search",
          material_sent: "search",
          material_chars: 90_000,
          sent_chars: null,
          summary_count: null,
          document_source: null,
          document_count: null,
          group_count: null,
          input_tokens: null,
          cached_tokens: null,
          chunk_count: 12,
          search_type: "mmr",
          mmr_variety: 50,
          rerank_model_id: null,
          rerank_model_label: null,
          searched_count: 48,
          rerank_pool_count: null,
        },
        warnings: ["Ranking failed: the model was busy. Passages were kept in search order."],
      };
      messages.push(reply);
      return HttpResponse.json(reply);
    }),
    http.get(`${API}/join/${TOKEN}/folders`, () =>
      HttpResponse.json([{ name: "acts", label: "Acts", is_custom: false }]),
    ),
    http.get(`${API}/join/${TOKEN}/documents`, () =>
      HttpResponse.json([
        {
          id: "d",
          category: "acts",
          filename: "RP Act.pdf",
          uploaded_at: null,
          embedding_status: "embedded",
          chunk_count: 3,
          char_count: 1200,
          embedding_error: null,
          source: "upload",
        },
      ]),
    ),
  );
}

describe("JoinPage", () => {
  it("recognises you, lets you join, and shows the conversation and every case document", async () => {
    const sent: unknown[] = [];
    useHearing([ANSWERED], sent);
    renderJoin();
    expect(await screen.findByText("WP(C) 640/2025")).toBeInTheDocument();
    expect(screen.getByText(/advocate for the respondent/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByText("Joined")).toBeInTheDocument();

    const conversation = screen.getByRole("region", { name: "Conversation" });
    expect(await within(conversation).findByText("What does Section 21 say?")).toBeInTheDocument();
    expect(within(conversation).getByText(/Prashant Bhushan · For the petitioner/)).toBeInTheDocument();
    expect(within(conversation).getByText("revision")).toBeInTheDocument(); // rendered as Markdown
    expect(within(conversation).getByText(/\[1\] RP Act\.pdf/)).toBeInTheDocument();

    const documents = screen.getByRole("region", { name: "Documents" });
    expect(await within(documents).findByText("RP Act.pdf")).toBeInTheDocument();
    expect(within(documents).getByRole("button", { name: "Open RP Act.pdf" })).toBeInTheDocument();
  });

  it("shows your name by Hearing, and the bench and advocates in green once they join", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json({ ...INFO, joined: ["Surya Kant", "Prashant Bhushan"] }),
      ),
      http.get(`${API}/join/${TOKEN}/messages`, () => HttpResponse.json([])),
      http.get(`${API}/join/${TOKEN}/arguments`, () =>
        HttpResponse.json({ items: [], ended_at: null, record_filename: null }),
      ),
      http.get(`${API}/join/${TOKEN}/folders`, () => HttpResponse.json([])),
      http.get(`${API}/join/${TOKEN}/documents`, () => HttpResponse.json([])),
    );
    renderJoin();
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(await within(heading).findByText("Rakesh Dwivedi")).toBeInTheDocument();
    expect(screen.getByText("Surya Kant (Lead)")).toHaveClass("text-success"); // joined
    expect(screen.getByText("Joymalya Bagchi")).not.toHaveClass("text-success");
    expect(screen.getByText("Prashant Bhushan")).toHaveClass("text-success");
    expect(screen.getByText("Petitioner:")).toBeInTheDocument();
    expect(screen.getByText("Respondent:")).toBeInTheDocument();
    expect(screen.getByText("Joymalya Bagchi").closest("p")).toHaveClass("text-title-medium"); // bigger
  });

  it("asks in the shared conversation and shows the AI's answer", async () => {
    const sent: { id: string; question: string }[] = [];
    useHearing([], sent);
    renderJoin();
    const box = await screen.findByRole("textbox", { name: "Ask about the case" });
    await userEvent.type(box, "What is the respondent's main argument?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("The respondent relies on Article 324.")).toBeInTheDocument();
    // With the Lead Judge's settings it was answered with, and what went wrong on the way.
    expect(
      screen.getByText("12 chunks · MMR, variety 50% · No re-ranking · 48 searched"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ranking failed: the model was busy/)).toBeInTheDocument();
    expect(sent[0]?.question).toBe("What is the respondent's main argument?");
    expect(sent[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(box).toHaveValue("");
  });

  it("tells someone not on the hearing why, and how to switch accounts", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json(
          { code: "not_on_hearing", message: "x@example.com isn't the email of a judge on this bench." },
          { status: 403 },
        ),
      ),
    );
    renderJoin();
    expect(await screen.findByText(/isn't the email of a judge on this bench/)).toBeInTheDocument();
    expect(screen.getByText(/Signed in with the wrong account\?/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Conversation" })).not.toBeInTheDocument();
  });

  it("asks for a verified email first", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json({ code: "email_not_verified", message: "Verify your email." }, { status: 403 }),
      ),
    );
    renderJoin();
    expect(await screen.findByText("Verify your email first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I've verified" })).toBeInTheDocument();
  });

  it("shows that the hearing has ended, with no Join button", async () => {
    useHearing([], []);
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json({ ...INFO, ended_at: "2026-12-05T06:00:00Z" }),
      ),
      http.get(`${API}/join/${TOKEN}/arguments`, () =>
        HttpResponse.json({ items: [], ended_at: "2026-12-05T06:00:00Z", record_filename: null }),
      ),
    );
    renderJoin();
    expect(await screen.findByText("Hearing ended")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join" })).not.toBeInTheDocument();
    expect(await screen.findByText("No arguments were made.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Ask about the case" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your argument" })).not.toBeInTheDocument();
  });

  it("explains a link that has closed", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json(
          { code: "join_closed", message: "This link works only on the day of the hearing." },
          { status: 410 },
        ),
      ),
    );
    renderJoin();
    expect(await screen.findByText("This link works only on the day of the hearing.")).toBeInTheDocument();
  });
});
