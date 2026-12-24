import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import type { BenchItem, CourtMessage, JoinInfo } from "../api";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";
import { JoinPage } from "./JoinPage";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";
const INFO: JoinInfo = {
  case_no: "WP(C) 640/2025",
  case_name: "Association for Democratic Reforms v. Election Commission of India",
  cross_exam: null,
  petitioners: "Association for Democratic Reforms",
  respondents: "Election Commission of India",
  key_issues: ["Validity of the special intensive revision"],
  case_description: "Challenge to the revision of electoral rolls in Bihar.",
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
  attendance: [],
  floor: null,
  ended_at: null,
  me: { name: "Rakesh Dwivedi", side: "respondent" },
  live_dictation_model_label: null,
  live_voice_model_label: null,
  advocate_photos: {},
  judge_photos: {},
  retrieval: {
    material_mode: "auto",
    chunk_count: 8,
    search_type: "similarity",
    mmr_variety: 50,
    rerank_model_id: null,
    max_output_tokens: 2048,
    document_source: "cleaned",
  },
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

const QUESTION: BenchItem = {
  id: "q1",
  kind: "question",
  pane: "human",
  author_name: "Joymalya Bagchi",
  author_side: "bench",
  text: "Why was Aadhaar excluded?",
  created_at: "2026-12-05T05:05:00Z",
  is_ai: false,
  model_label: null,
  status: "made",
  error: null,
  sources: [],
  to_name: null,
  question_id: null,
  replying: null,
  has_prompt: false,
};
const AI_QUESTION: BenchItem = {
  ...QUESTION,
  id: "q2",
  pane: "ai",
  is_ai: true,
  model_label: "Gemini 3.7 Flash",
  text: "Counsel, what notice did the deleted electors get [1]?",
  to_name: "Rakesh Dwivedi",
  created_at: "2026-12-05T05:07:00Z",
  sources: [{ citation_number: 1, category: "acts", filename: "RP Act.pdf" }],
  has_prompt: true,
};
const REPLY: BenchItem = {
  ...QUESTION,
  id: "r1",
  kind: "reply",
  author_name: "Prashant Bhushan",
  author_side: "petitioner",
  text: "It is not proof of citizenship, My Lords.",
  created_at: "2026-12-05T05:06:00Z",
  question_id: "q1",
};
const inFiveMinutes = () => new Date(Date.now() + 5 * 60_000).toISOString();

function renderJoin() {
  const page = (
    <PreferencesProvider>
      <JoinPage />
    </PreferencesProvider>
  );
  const router = createMemoryRouter([{ path: "/join/:token", element: page }], {
    initialEntries: [`/join/${TOKEN}`],
  });
  renderWithClient(<RouterProvider router={router} />);
}

function useHearing(messages: CourtMessage[], sent: unknown[], bench: BenchItem[] = []) {
  server.use(
    http.get(`${API}/join/${TOKEN}/bench`, () => HttpResponse.json({ items: bench, ended_at: null })),
    http.put(`${API}/join/${TOKEN}/retrieval`, async ({ request }) =>
      HttpResponse.json(await request.json()),
    ),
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
  it("loads the bench's questions again when one is pushed before they have loaded", async () => {
    let isSaved = false; // the server's questions: none until the question is saved and pushed
    server.use(
      http.get(`${API}/join/${TOKEN}`, () => HttpResponse.json(INFO)),
      http.put(`${API}/join/${TOKEN}/retrieval`, async ({ request }) =>
        HttpResponse.json(await request.json()),
      ),
      http.get(`${API}/join/${TOKEN}/arguments`, () =>
        HttpResponse.json({ items: [], ended_at: null, record_filename: null }),
      ),
      http.get(`${API}/join/${TOKEN}/folders`, () => HttpResponse.json([])),
      http.get(`${API}/join/${TOKEN}/bench`, async () => {
        const saved = isSaved ? [QUESTION] : []; // as read now…
        await new Promise((resolve) => setTimeout(resolve, 300)); // …and delivered slowly
        return HttpResponse.json({ items: saved, ended_at: null });
      }),
      http.get(`${API}/join/${TOKEN}/events`, () => {
        const frame = `data: ${JSON.stringify({ type: "bench", item: QUESTION })}\n\n`;
        const stream = new ReadableStream({
          start(controller) {
            setTimeout(() => {
              isSaved = true; // a judge asks while the page is still loading the questions
              controller.enqueue(new TextEncoder().encode(frame));
            }, 50);
          },
        });
        return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );
    renderJoin();
    expect(await screen.findByText("Why was Aadhaar excluded?", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("gives each judge and advocate their own Retrieval settings, saved for them", async () => {
    localStorage.clear();
    localStorage.setItem("judiciary.chunk_count", "12"); // chosen on Ask AI in this browser
    let saved: unknown = null;
    useHearing([], []);
    server.use(
      http.put(`${API}/join/${TOKEN}/retrieval`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        saved = body;
        return HttpResponse.json(body);
      }),
    );
    renderJoin();
    // Settings, right of Case Details, opens them in a pop-up.
    const caseDetails = await screen.findByRole("button", { name: "Case Details" });
    const settingsButton = screen.getByRole("button", { name: "Settings" });
    expect(
      Boolean(caseDetails.compareDocumentPosition(settingsButton) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    await userEvent.click(settingsButton);
    const popup = await screen.findByRole("dialog", { name: "Settings" });
    const settings = within(popup).getByRole("region", { name: "Retrieval settings" });
    expect(within(popup).getByText(/Automatic · 12 chunks · Similarity/)).toBeInTheDocument();
    await waitFor(() => expect(saved).toEqual({ ...INFO.retrieval, chunk_count: 12 }));
    expect(
      await within(settings).findByText(/The AI answers your questions in this hearing/),
    ).toBeInTheDocument();
    localStorage.clear();
  });

  it("recognises you, lets you join, and shows the bench's questions and every case document", async () => {
    const sent: unknown[] = [];
    useHearing([], sent, [QUESTION, REPLY, AI_QUESTION]);
    renderJoin();
    expect(await screen.findByText("WP(C) 640/2025")).toBeInTheDocument();
    expect(screen.getByText(/advocate for the respondent/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByText("Joined")).toBeInTheDocument();

    // Two windows: the judges' own questions, and the AI judge's.
    const human = screen.getByRole("region", { name: "Human judges" });
    expect(await within(human).findByText("Why was Aadhaar excluded?")).toBeInTheDocument();
    expect(within(human).getByText(/Joymalya Bagchi · Bench/)).toHaveTextContent("to all counsel");
    expect(within(human).getByText("It is not proof of citizenship, My Lords.")).toBeInTheDocument();
    const ai = screen.getByRole("region", { name: "AI judge" });
    expect(
      within(ai).getByText("Counsel, what notice did the deleted electors get [1]?"),
    ).toBeInTheDocument();
    expect(within(ai).getByText(/AI judge · Gemini 3.7 Flash/)).toBeInTheDocument();
    expect(within(ai).getByText(/to Rakesh Dwivedi/)).toBeInTheDocument();
    // What the AI judge was given, and what it cites: links that open dialogs.
    server.use(
      http.get(`${API}/join/${TOKEN}/bench/q2/prompt`, () =>
        HttpResponse.json({
          messages: [
            { role: "system", content: "You sit on the bench in a live hearing." },
            { role: "human", content: "CASE DETAILS: …" },
          ],
          is_truncated: false,
        }),
      ),
    );
    await userEvent.click(within(ai).getByRole("button", { name: "Prompt" }));
    const prompt = await screen.findByRole("dialog", { name: "Prompt sent to the model" });
    expect(await within(prompt).findByText(/You sit on the bench in a live hearing/)).toBeInTheDocument();
    await userEvent.click(within(prompt).getByRole("button", { name: "Close" }));
    expect(within(ai).getByRole("button", { name: "Passages" })).toBeInTheDocument();
    await userEvent.click(within(ai).getByRole("button", { name: "Sources (1)" }));
    const cites = await screen.findByRole("dialog", { name: "Documents the AI judge was given" });
    expect(within(cites).getByText("[1]")).toBeInTheDocument();
    expect(within(cites).getByRole("button", { name: "Open RP Act.pdf" })).toBeInTheDocument();
    await userEvent.click(within(cites).getByRole("button", { name: "Close" }));
    // A judge's own question has no AI material.
    expect(within(human).queryByRole("button", { name: "Prompt" })).not.toBeInTheDocument();
    // An advocate asks nothing: they reply.
    expect(screen.queryByRole("textbox", { name: "Your question or comment" })).not.toBeInTheDocument();
    // Human judges: Reply takes the turn. AI judge: AI answers at once (its model: Retrieval settings).
    expect(within(human).getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(within(human).queryByRole("button", { name: /^AI: answer / })).not.toBeInTheDocument();
    expect(within(ai).getByRole("button", { name: /^AI: answer / })).toBeInTheDocument();
    expect(within(ai).getByRole("button", { name: /^AI: answer / })).toHaveAttribute(
      "title",
      expect.stringContaining("with Gemini 2.5 Flash Lite (Retrieval settings)") as string,
    );
    expect(within(ai).queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();

    const documents = screen.getByRole("region", { name: "Documents" });
    expect(await within(documents).findByText("RP Act.pdf")).toBeInTheDocument();
    expect(within(documents).getByRole("button", { name: "Open RP Act.pdf" })).toBeInTheDocument();
  });

  it("shows your name by Hearing, and the bench and advocates in green once they join", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json({
          ...INFO,
          joined: ["Surya Kant", "Prashant Bhushan"],
          attendance: [
            { name: "Surya Kant", side: "bench", joined_at: "2026-12-05T09:35:00Z" },
            { name: "Prashant Bhushan", side: "petitioner", joined_at: "2026-12-05T09:40:00Z" },
          ],
        }),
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
    // Joined: a green chip with the time; not yet: the plain name.
    expect(screen.getByText(/^Surya Kant \(Lead\) · Joined /).parentElement).toHaveClass(
      "bg-success-container",
    );
    expect(screen.getByText(/^Prashant Bhushan · Joined /).parentElement).toHaveClass("bg-success-container");
    expect(screen.getByText("Joymalya Bagchi").parentElement).not.toHaveClass("bg-success-container");
    expect(screen.getByText("Petitioner:")).toBeInTheDocument();
    expect(screen.getByText("Respondent:")).toBeInTheDocument();
    expect(screen.getByText("Joymalya Bagchi").closest("div")).toHaveClass("text-title-medium"); // bigger
  });

  it("shows what others do as it's pushed: who joins, the bench's questions and who is replying", async () => {
    const frames = [
      { type: "hello" },
      {
        type: "attendance",
        attendance: [{ name: "Joymalya Bagchi", side: "bench", joined_at: "2026-12-05T05:00:00Z" }],
      },
      { type: "bench", item: { ...AI_QUESTION, status: "writing", text: "", sources: [] } },
      { type: "bench", item: AI_QUESTION },
      {
        type: "bench",
        item: {
          ...QUESTION,
          replying: {
            name: "Prashant Bhushan",
            started_at: "2026-12-05T05:08:00Z",
            ends_at: inFiveMinutes(),
          },
        },
      },
      {
        type: "floor",
        floor: { name: "Rakesh Dwivedi", side: "respondent", called_at: "2026-12-05T05:10:00Z" },
      },
    ];
    let benchReads = 0;
    server.use(
      http.put(`${API}/join/${TOKEN}/retrieval`, async ({ request }) =>
        HttpResponse.json(await request.json()),
      ),
      http.get(`${API}/join/${TOKEN}`, () => HttpResponse.json(INFO)),
      http.get(`${API}/join/${TOKEN}/bench`, () => {
        benchReads += 1;
        return HttpResponse.json({ items: [], ended_at: null });
      }),
      http.get(`${API}/join/${TOKEN}/arguments`, () =>
        HttpResponse.json({ items: [], ended_at: null, record_filename: null }),
      ),
      http.get(`${API}/join/${TOKEN}/folders`, () => HttpResponse.json([])),
      http.get(`${API}/join/${TOKEN}/events`, () => {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            // Pushed a moment after the page opens, as when the bench asks after you join.
            setTimeout(() => {
              for (const frame of frames)
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
            }, 300);
            // left open, as the server keeps it
          },
        });
        return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );
    renderJoin();
    expect(
      await screen.findByText("Counsel, what notice did the deleted electors get [1]?"),
    ).toBeInTheDocument();
    expect(await screen.findByText(/^Joymalya Bagchi · Joined /)).toBeInTheDocument(); // joined, pushed
    // Prashant Bhushan holds the turn on the judge's question: Reply waits.
    expect(await screen.findByText(/Prashant Bhushan is replying · [45]:\d\d left/)).toBeInTheDocument();
    const human = screen.getByRole("region", { name: "Human judges" });
    expect(within(human).getByRole("button", { name: "Reply" })).toHaveAttribute("aria-disabled", "true");
    expect(benchReads).toBeLessThanOrEqual(2); // everything else came by push
    // The Lead Judge called on this advocate: their name by "Hearing" is highlighted.
    expect(await screen.findByText("The bench has called on you.")).toHaveAttribute("role", "status");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(within(heading).getByText("Rakesh Dwivedi")).toHaveClass("bg-primary");
  });

  it("counts down the time the bench gave you, and says when it's up", async () => {
    useHearing([], []);
    const calledOn = (endsAt: string) => ({
      ...INFO,
      floor: {
        name: INFO.me.name,
        side: INFO.me.side,
        called_at: "2026-12-05T05:10:00Z",
        time_limit_minutes: 10,
        ends_at: endsAt,
      },
    });
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json(calledOn(new Date(Date.now() + 10 * 60_000).toISOString())),
      ),
    );
    renderJoin();
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(await within(heading).findByText(/· (10:00|9:5\d) left/)).toBeInTheDocument();
    expect(screen.getByText("The bench has called on you, for 10 minutes.")).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("turns your name red when your time is up", async () => {
    useHearing([], []);
    server.use(
      http.get(`${API}/join/${TOKEN}`, () =>
        HttpResponse.json({
          ...INFO,
          floor: {
            name: INFO.me.name,
            side: INFO.me.side,
            called_at: "2026-12-05T05:10:00Z",
            time_limit_minutes: 2,
            ends_at: new Date(Date.now() - 65_000).toISOString(),
          },
        }),
      ),
    );
    renderJoin();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your time is up.");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(within(heading).getByText(/Time's up · 1:0\d over/)).toBeInTheDocument();
    expect(within(heading).getByText(/Time's up/).parentElement).toHaveClass("bg-error");
  });

  it("has the AI answer the question for you at once with the model chosen under Ask with", async () => {
    const sent: unknown[] = [];
    let thread: BenchItem[] = [AI_QUESTION];
    useHearing([], [], thread);
    server.use(
      http.get(`${API}/join/${TOKEN}/bench`, () => HttpResponse.json({ items: thread, ended_at: null })),
      http.post(`${API}/join/${TOKEN}/bench/questions/q2/replies/ai`, async ({ request }) => {
        const body = (await request.json()) as { id: string; model_id: string };
        sent.push(body);
        thread = [
          AI_QUESTION,
          {
            ...REPLY,
            id: body.id,
            author_name: "Rakesh Dwivedi",
            author_side: "respondent",
            pane: "ai",
            question_id: "q2",
            is_ai: true,
            model_label: "Gemini 3.7 Flash",
            has_prompt: true,
            text: "My Lords, notice was given under Rule 21A.",
          },
        ];
        return HttpResponse.json({ items: thread, ended_at: null });
      }),
    );
    renderJoin();
    const ai = await screen.findByRole("region", { name: "AI judge" });
    await userEvent.click(await within(ai).findByRole("button", { name: /^AI: answer / }));
    expect(await within(ai).findByText("My Lords, notice was given under Rule 21A.")).toBeInTheDocument();
    expect(within(ai).getByText(/By AI · Gemini 3.7 Flash/)).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ model_id: "gemini-2.5-flash-lite" });
    expect(screen.queryByRole("textbox", { name: "Your reply" })).not.toBeInTheDocument();
  });

  it("takes the turn on a Human judges question, types a reply in the box that opens under it and sends it with ↵", async () => {
    const asked: BenchItem = { ...AI_QUESTION, pane: "human" };
    const sent: unknown[] = [];
    let thread: BenchItem[] = [asked];
    useHearing([], [], thread);
    server.use(
      http.get(`${API}/join/${TOKEN}/bench`, () => HttpResponse.json({ items: thread, ended_at: null })),
      http.post(`${API}/join/${TOKEN}/bench/questions/q2/turn`, () => {
        thread = [
          {
            ...asked,
            replying: {
              name: "Rakesh Dwivedi",
              started_at: "2026-12-05T05:08:00Z",
              ends_at: inFiveMinutes(),
            },
          },
        ];
        return HttpResponse.json({ items: thread, ended_at: null });
      }),
      http.post(`${API}/join/${TOKEN}/bench/questions/q2/replies`, async ({ request }) => {
        const body = (await request.json()) as { id: string; text: string };
        sent.push(body);
        thread = [
          asked,
          {
            ...REPLY,
            id: "r2",
            author_name: "Rakesh Dwivedi",
            author_side: "respondent",
            pane: "human",
            question_id: "q2",
            text: body.text,
          },
        ];
        return HttpResponse.json({ items: thread, ended_at: null });
      }),
    );
    renderJoin();
    const ai = await screen.findByRole("region", { name: "Human judges" });
    await userEvent.click(await within(ai).findByRole("button", { name: "Reply" }));
    expect(await within(ai).findByText(/You are replying · [45]:\d\d left/)).toBeInTheDocument();
    // The box opens under the question: mic ▾ and ↵, no AI draft.
    const box = within(ai).getByRole("textbox", { name: "Your reply" });
    expect(within(ai).getByRole("button", { name: "Dictate" })).toBeInTheDocument();
    expect(within(ai).getByRole("button", { name: "How to dictate" })).toBeInTheDocument();
    expect(within(ai).queryByRole("button", { name: "AI" })).not.toBeInTheDocument();
    expect(within(ai).queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();
    await userEvent.type(box, "My Lords, notice was given under Rule 21A. The list is public.");
    await userEvent.click(within(ai).getByRole("button", { name: "Send reply" }));
    expect(
      await within(ai).findByText("My Lords, notice was given under Rule 21A. The list is public."),
    ).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ text: "My Lords, notice was given under Rule 21A. The list is public." });
    expect(screen.queryByRole("textbox", { name: "Your reply" })).not.toBeInTheDocument();
  });

  it("lets a judge dictate into the Human judges window and ask, the AI judge ask, and the AI draft the order", async () => {
    const asked: unknown[] = [];
    // The Lead Judge has called on Rakesh Dwivedi: To starts on him.
    const judge = {
      ...INFO,
      me: { name: "Joymalya Bagchi", side: "bench" as const },
      floor: { name: "Rakesh Dwivedi", side: "respondent", called_at: "2026-12-05T05:10:00Z" },
    };
    useHearing([], []);
    server.use(
      http.get(`${API}/join/${TOKEN}`, () => HttpResponse.json(judge)),
      http.post(`${API}/join/${TOKEN}/bench/questions`, async ({ request }) => {
        const body = (await request.json()) as { id: string; text: string; to_name: string | null };
        asked.push(body);
        return HttpResponse.json({
          items: [{ ...QUESTION, id: "q9", text: body.text, to_name: body.to_name }],
          ended_at: null,
        });
      }),
      http.post(`${API}/join/${TOKEN}/bench/questions/ai`, async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json({ items: [{ ...AI_QUESTION, to_name: null }], ended_at: null });
      }),
      http.post(`${API}/join/${TOKEN}/order/draft`, () =>
        HttpResponse.json({
          text: "1. Heard counsel. 2. List on [date].",
          model_label: "Gemini 3.7 Flash",
          sources: [],
        }),
      ),
    );
    renderJoin();
    // Judges don't argue: they write the Order, in a panel that starts closed.
    // The order is in a pop-up, opened by Order (right of Settings).
    expect(screen.queryByRole("region", { name: "Order" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Order" }));
    const orderPopup = await screen.findByRole("dialog", { name: "Order" });
    expect(within(orderPopup).getByText("No order written yet")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your argument" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Arguments" })).queryByRole("textbox"),
    ).not.toBeInTheDocument();

    // The last box in Human judges is always there to type in (like a message box): the
    // microphone and its ▾ inside it, and ↵ to ask. No Human, Type or Dictate with buttons.
    const question = screen.getByRole("textbox", { name: "Your question or comment" });
    const askForm = question.closest("form");
    if (!askForm) throw new Error("The question box should be in a form");
    const human = within(askForm).getByRole("region", { name: "Human judges" });
    const ai = within(askForm).getByRole("region", { name: "AI judge" });
    expect(human).toContainElement(question);
    for (const gone of ["Human", "Type"]) {
      expect(within(askForm).queryByRole("button", { name: gone })).not.toBeInTheDocument();
    }
    expect(within(askForm).queryByRole("combobox", { name: "Dictate with" })).not.toBeInTheDocument();
    const mic = within(human).getByRole("button", { name: "Dictate" });
    const askButton = within(human).getByRole("button", { name: "Ask" });
    expect(askButton).toBeDisabled(); // nothing to ask yet
    await userEvent.click(within(human).getByRole("button", { name: "How to dictate" }));
    const menu = within(human).getByRole("menu", { name: "How to dictate" });
    expect(within(menu).getByRole("menuitemradio", { name: "The browser (free)" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(menu).getByRole("menuitemradio", { name: "Hindi" })).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole("menuitemradio", { name: "Hindi" }));
    expect(within(human).queryByRole("menu")).not.toBeInTheDocument();
    expect(mic).toBeInTheDocument();

    const follows = (first: Element, second: Element) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    // The AI judge's last box: where the AI writes, with AI (rightmost) and which model and
    // thinking it uses (chosen under Retrieval settings).
    const aiButton = within(ai).getByRole("button", { name: "AI" });
    expect(within(askForm).queryByRole("combobox", { name: "Ask with" })).not.toBeInTheDocument();
    expect(within(ai).queryByText(/\(Retrieval settings\)/)).not.toBeInTheDocument();
    // The AI's voice and Join audio and video: left of AI, and left of the microphone.
    // Join audio and video (your camera and microphone): only in your own box, left of the
    // microphone. The AI's box keeps just the AI's voice on/off, left of AI.
    const join = within(human).getByRole("button", { name: "Join audio and video" });
    expect(join).toHaveAttribute("title", expect.stringMatching(/^See and hear the bench/) as string);
    expect(follows(join, mic)).toBe(true);
    expect(follows(within(human).getByRole("button", { name: /AI advocate's voice/ }), join)).toBe(true);
    expect(within(ai).queryByRole("button", { name: "Join audio and video" })).not.toBeInTheDocument();
    expect(follows(within(ai).getByRole("button", { name: /AI advocate's voice/ }), aiButton)).toBe(true);
    expect(follows(ai, aiButton)).toBe(true);
    expect(
      within(askForm).getByText(/^Type in the box, or press the microphone and speak/),
    ).toBeInTheDocument();
    expect(within(askForm).getByText(/^AI: the AI judge puts a question at once/)).toBeInTheDocument();
    // A To under Human judges and one beside AI, both on the advocate the Lead Judge called on.
    const [humanTo, aiTo] = within(askForm).getAllByRole("combobox", { name: "To" });
    if (!humanTo || !aiTo) throw new Error("Both To choosers should be there");
    expect(follows(human, humanTo) && follows(aiButton, aiTo)).toBe(true);
    expect(humanTo).toHaveValue("Rakesh Dwivedi");
    expect(aiTo).toHaveValue("Rakesh Dwivedi");

    // Enter asks (Shift+Enter would start a new line); the box stays, empty, for the next one.
    await userEvent.type(question, "How many were deleted?{Enter}");
    expect(await within(human).findByText("How many were deleted?")).toBeInTheDocument();
    await waitFor(() => expect(question).toHaveValue(""));
    expect(asked[0]).toMatchObject({ text: "How many were deleted?", to_name: "Rakesh Dwivedi" });

    // The AI judge, this time to all counsel; then To goes back to the one called on.
    await userEvent.selectOptions(aiTo, "");
    await userEvent.click(aiButton);
    expect(
      await within(ai).findByText("Counsel, what notice did the deleted electors get [1]?"),
    ).toBeInTheDocument();
    expect(asked[1]).toMatchObject({ model_id: "gemini-2.5-flash-lite", to_name: null });
    await waitFor(() => expect(aiTo).toHaveValue("Rakesh Dwivedi"));
    expect(within(ai).queryByRole("button", { name: "Reply" })).not.toBeInTheDocument(); // judges don't reply

    const order = screen.getByRole("textbox", { name: "The order" });
    const orderForm = order.closest("form");
    if (!orderForm) throw new Error("The order box should be in a form");
    // The order in two windows: Human judge (type or dictate, ↵ saves) and AI judge (drafts).
    const humanOrder = within(orderForm).getByRole("region", { name: "Human judge" });
    expect(humanOrder).toContainElement(order);
    expect(within(humanOrder).getByRole("button", { name: "Save order" })).toBeDisabled();
    expect(within(orderForm).getByRole("region", { name: "AI judge" })).toContainElement(
      within(orderForm).getByRole("button", { name: "AI" }),
    );
    await userEvent.click(within(orderForm).getByRole("button", { name: "AI" }));
    await waitFor(() => expect(order).toHaveValue("1. Heard counsel. 2. List on [date]."));
  });

  it("points To at whoever the Lead Judge calls on, even after a judge picked by hand", async () => {
    const judge = { ...INFO, me: { name: "Joymalya Bagchi", side: "bench" as const }, floor: null };
    let push: (frame: unknown) => void = () => undefined;
    useHearing([], []);
    server.use(
      http.get(`${API}/join/${TOKEN}`, () => HttpResponse.json(judge)),
      http.get(`${API}/join/${TOKEN}/events`, () => {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            push = (frame) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
            push({ type: "hello" });
          },
        });
        return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );
    renderJoin();
    const box = await screen.findByRole("textbox", { name: "Your question or comment" });
    const askForm = box.closest("form");
    if (!askForm) throw new Error("The question box should be in a form");
    const [humanTo, aiTo] = within(askForm).getAllByRole("combobox", { name: "To" });
    if (!humanTo || !aiTo) throw new Error("Both To choosers should be there");
    expect(humanTo).toHaveValue(""); // nobody called on: all counsel
    await userEvent.selectOptions(humanTo, "Rakesh Dwivedi"); // picked by hand

    // The Lead Judge calls on Prashant Bhushan: both To follow, and the bench sees who it is.
    push({
      type: "floor",
      floor: { name: "Prashant Bhushan", side: "petitioner", called_at: "2026-12-05T05:10:00Z" },
    });
    await waitFor(() => expect(humanTo).toHaveValue("Prashant Bhushan"));
    expect(aiTo).toHaveValue("Prashant Bhushan");
    expect(screen.getByText("(called on by the bench)", { exact: false })).toBeInTheDocument();
  });

  it("shows an advocate's words live in a pop-up while they speak, not to the speaker", async () => {
    let push: (frame: unknown) => void = () => undefined;
    useHearing([], []);
    server.use(
      http.get(`${API}/join/${TOKEN}/events`, () => {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            push = (frame) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
            push({ type: "hello" });
          },
        });
        return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream" } });
      }),
    );
    renderJoin();
    await screen.findByRole("region", { name: "Human judges" });
    const words = (name: string, side: string, text: string | null) => ({
      type: "speaking",
      name,
      side: text ? side : null,
      text,
      at: text ? new Date().toISOString() : null,
    });
    push(words("Prashant Bhushan", "petitioner", "My Lords, the revision"));
    push(words(INFO.me.name, "respondent", "Our own words")); // the viewer: no pop-up for them
    const popup = await screen.findByRole("region", { name: "Prashant Bhushan is speaking" });
    expect(within(popup).getByText("Prashant Bhushan is speaking…")).toBeInTheDocument();
    expect(within(popup).getByText("for the petitioner")).toBeInTheDocument();
    expect(within(popup).getByText("My Lords, the revision")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: `${INFO.me.name} is speaking` })).not.toBeInTheDocument();

    push(words("Prashant Bhushan", "petitioner", "My Lords, the revision is arbitrary"));
    expect(await within(popup).findByText("My Lords, the revision is arbitrary")).toBeInTheDocument();
    await userEvent.click(within(popup).getByRole("button", { name: "Hide Prashant Bhushan's words" }));
    expect(within(popup).queryByText("My Lords, the revision is arbitrary")).not.toBeInTheDocument();

    push(words("Prashant Bhushan", "petitioner", null)); // saved, or stopped
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Prashant Bhushan is speaking" })).not.toBeInTheDocument(),
    );

    // The AI arguing for an advocate: its words live too, marked By AI.
    push({
      ...words("A.M. Singhvi", "petitioner", "My Lords, the Commission"),
      is_ai: true,
      model_label: "Gemini 3.7 Flash",
    });
    const ai = await screen.findByRole("region", { name: "The AI is arguing for A.M. Singhvi" });
    expect(within(ai).getByText("The AI is arguing for A.M. Singhvi…")).toBeInTheDocument();
    expect(within(ai).getByText("for the petitioner · By AI · Gemini 3.7 Flash")).toBeInTheDocument();
    expect(within(ai).getByText("My Lords, the Commission")).toBeInTheDocument();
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
    expect(await screen.findByText("Nothing was recorded.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();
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

it("advocates and the other judges open Case Details beside the case number", async () => {
  useHearing([], []);
  renderJoin();
  await userEvent.click(await screen.findByRole("button", { name: "Case Details" }));
  const dialog = await screen.findByRole("dialog", { name: /Case Details · WP\(C\) 640\/2025/ });
  expect(within(dialog).getByText("Election Commission of India")).toBeInTheDocument();
  expect(within(dialog).getByText("Validity of the special intensive revision")).toBeInTheDocument();
  expect(
    within(dialog).getByText("Challenge to the revision of electoral rolls in Bihar."),
  ).toBeInTheDocument();
});

it("shows your photo, small, to the right of your name at the top", async () => {
  useHearing([], []);
  server.use(
    http.get(`${API}/join/${TOKEN}`, () =>
      HttpResponse.json({ ...INFO, advocate_photos: { [INFO.me.name]: "rakesh-dwivedi" } }),
    ),
    http.get(`${API}/join/${TOKEN}/photos/rakesh-dwivedi`, () =>
      HttpResponse.arrayBuffer(new Uint8Array([0xff, 0xd8, 0xff]).buffer, {
        headers: { "Content-Type": "image/jpeg" },
      }),
    ),
  );
  renderJoin();
  const heading = await screen.findByRole("heading", { level: 1 });
  const photo = await within(heading).findByRole("img", { name: `Photo of ${INFO.me.name}` });
  expect(heading).toHaveTextContent(new RegExp(`^Hearing\\s*${INFO.me.name}$`));
  expect(within(heading).getByText(INFO.me.name).compareDocumentPosition(photo)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});
