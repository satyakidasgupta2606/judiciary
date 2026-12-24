import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourtArgument, CourtArguments } from "@/features/join/api";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { joinKeys } from "@/features/join/api";
import * as chime from "../chime";
import { ArgumentsBox } from "./ArgumentsBox";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";

/** A stand-in for the browser's speech recognition: the test says what was "heard". */
class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {
    this.onend?.();
  }
  hear(transcript: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript } }] });
  }
}

/** A stand-in for MediaRecorder: "records" one chunk of audio. */
class FakeRecorder {
  static isTypeSupported = (type: string) => type.startsWith("audio/webm");
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: { getTracks: () => { stop: () => void }[] }) {}
  start() {
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    this.ondataavailable?.({ data: new Blob(["VOICE"], { type: "audio/webm" }) });
    this.state = "inactive";
    this.onstop?.();
  }
}

type Window = { webkitSpeechRecognition?: unknown; MediaRecorder?: unknown };

beforeEach(() => {
  (window as Window).webkitSpeechRecognition = FakeRecognition;
});
afterEach(() => {
  delete (window as Window).webkitSpeechRecognition;
  delete (window as Window).MediaRecorder;
  vi.unstubAllGlobals();
});

type Sent = { id: string; text: string; audio: File | null };

function useArguments(state: CourtArguments, sent: Sent[]) {
  server.use(
    http.get(`${API}/join/${TOKEN}/arguments`, () => HttpResponse.json(state)),
    http.post(`${API}/join/${TOKEN}/arguments`, async ({ request }) => {
      const form = await request.formData();
      const audio = form.get("audio");
      const item = {
        id: form.get("id") as string,
        text: form.get("text") as string,
        audio: typeof audio === "object" && audio !== null ? audio : null, // a File from another realm
      };
      sent.push(item);
      state.items.push({
        id: item.id,
        author_name: "Prashant Bhushan",
        author_side: "petitioner",
        text: item.text,
        created_at: "2026-12-05T05:12:00Z",
        has_audio: item.audio !== null,
        kind: "argument",
        exam_id: null,
        witness_name: null,
        ...MADE,
      });
      return HttpResponse.json(state);
    }),
    http.get(`${API}/join/${TOKEN}/arguments/:id/audio`, () =>
      HttpResponse.arrayBuffer(new TextEncoder().encode("VOICE").buffer, {
        headers: { "Content-Type": "audio/webm" },
      }),
    ),
  );
}

/** The fields of an argument a person made themselves. */
const MADE: Pick<CourtArgument, "is_ai" | "status" | "model_label" | "error" | "sources" | "has_prompt"> = {
  is_ai: false,
  has_prompt: false,
  status: "made",
  model_label: null,
  error: null,
  sources: [],
};

const empty = (): CourtArguments => ({ items: [], ended_at: null, record_filename: null });

describe("ArgumentsBox", () => {
  it("lets the AI argue for you with the chosen model, and shows it marked By AI", async () => {
    const state = empty();
    let request: { id: string; model_id: string } | null = null;
    server.use(
      http.get(`${API}/join/${TOKEN}/arguments`, () => HttpResponse.json(state)),
      http.post(`${API}/join/${TOKEN}/arguments/ai`, async ({ request: sent }) => {
        request = (await sent.json()) as { id: string; model_id: string };
        state.items.push({
          id: request.id.replaceAll("-", ""), // as the server keeps it
          author_name: "Prashant Bhushan",
          author_side: "petitioner",
          text: "My Lords, Section 21 requires a summary revision [1].",
          created_at: "2026-12-05T05:12:00Z",
          has_audio: false,
          kind: "argument",
          exam_id: null,
          witness_name: null,
          is_ai: true,
          has_prompt: true,
          status: "made",
          model_label: "Gemini 2.5 Flash Lite",
          error: null,
          sources: [{ citation_number: 1, category: "acts", filename: "RP Act.pdf" }],
        });
        return HttpResponse.json(state);
      }),
    );
    server.use(
      http.get(`${API}/join/${TOKEN}/arguments/:id/prompt`, () =>
        HttpResponse.json({
          messages: [
            { role: "system", content: "You take part in a live hearing, speaking for Prashant Bhushan." },
            { role: "human", content: "CASE DETAILS: … ARGUMENTS SO FAR: We open." },
          ],
          is_truncated: false,
        }),
      ),
      http.get(`${API}/join/${TOKEN}/arguments/:id/passages`, () =>
        HttpResponse.json({
          search_type: "similarity",
          mmr_variety: null,
          rerank_model_label: null,
          material_sent: "search",
          rank_warning: null,
          items: [
            {
              position: 1,
              category: "acts",
              filename: "RP Act.pdf",
              text: "Section 21 …",
              similarity: 0.81,
              mmr_order: null,
              rerank_score: null,
              citation_number: 1,
            },
          ],
        }),
      ),
      http.get(`${API}/join/${TOKEN}/folders`, () =>
        HttpResponse.json([{ name: "acts", label: "Acts", is_built_in: true }]),
      ),
    );
    localStorage.clear();
    localStorage.setItem("judiciary.court_thinking", "Medium"); // chosen under Retrieval settings
    renderWithClient(<ArgumentsBox token={TOKEN} viewerName="Prashant Bhushan" />);
    // Two boxes: Human advocate and AI advocate.
    expect(screen.getByRole("region", { name: "Human advocate" })).toBeInTheDocument();
    const aiAdvocate = screen.getByRole("region", { name: "AI advocate" });
    // A ? beside each title explains the box on hover.
    expect(
      within(screen.getByRole("region", { name: "Human advocate" })).getByRole("img", {
        name: /^About Human advocate: Type, or press the microphone/,
      }),
    ).toHaveAttribute("title", expect.stringMatching(/↵ or Enter saves it\.$/) as string);
    expect(within(aiAdvocate).getByRole("img", { name: /^About AI advocate:/ })).toHaveAttribute(
      "title",
      expect.stringMatching(/^The AI makes your next submission.*chosen in Retrieval settings\.$/) as string,
    );
    // Its model and thinking are chosen under Retrieval settings (here: Medium, from before): no
    // caption in the box.
    expect(within(aiAdvocate).queryByText(/\(Retrieval settings\)/)).not.toBeInTheDocument();
    // No Prompt or Passages in the AI box: each AI argument has its own, in the list. Those in the
    // Human box are for the AI's review of Points for the Human.
    expect(within(aiAdvocate).queryByRole("button", { name: "Prompt" })).not.toBeInTheDocument();
    const humanBox = screen.getByRole("region", { name: "Human advocate" });
    expect(within(humanBox).getByRole("button", { name: "Prompt" })).toHaveAttribute(
      "title",
      expect.stringMatching(/^Press Review with AI first/) as string,
    );
    expect(screen.getByRole("button", { name: "Dictate" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "AI" }));
    expect(
      await screen.findByText("My Lords, Section 21 requires a summary revision [1]."),
    ).toBeInTheDocument();
    expect(request).toMatchObject({ model_id: "gemini-2.5-flash-lite", thinking_level: "Medium" });
    expect(screen.getByText(/By AI · Gemini 2.5 Flash Lite/)).toBeInTheDocument();
    // Its citations, in a dialog: each document to open.
    await userEvent.click(screen.getByRole("button", { name: "Cites (1)" }));
    const cites = await screen.findByRole("dialog", { name: "Cited documents" });
    expect(within(cites).getByText("RP Act.pdf")).toBeInTheDocument();
    expect(within(cites).getByRole("button", { name: "Open RP Act.pdf" })).toBeInTheDocument();
    await userEvent.click(within(cites).getByRole("button", { name: "Close" }));

    // What the AI was given for it: the prompt…
    const made = (await screen.findByText("My Lords, Section 21 requires a summary revision [1].")).closest(
      "li",
    );
    if (!made) throw new Error("The argument should be a list item");
    await userEvent.click(within(made).getByRole("button", { name: "Prompt" }));
    const prompt = await screen.findByRole("dialog", { name: "Prompt sent to the model" });
    expect(await within(prompt).findByText(/speaking for Prashant Bhushan/)).toBeInTheDocument();
    expect(
      within(prompt).getByText(/^Case details, retrieved passages and the arguments so far ·/),
    ).toBeInTheDocument();
    await userEvent.click(within(prompt).getByRole("button", { name: "Close" }));
    // …and the passages found.
    await userEvent.click(within(made).getByRole("button", { name: "Passages" }));
    const passages = await screen.findByRole("dialog", { name: "Passages found" });
    expect(await within(passages).findByText("Acts — RP Act.pdf")).toBeInTheDocument();
    localStorage.clear();
  });

  it("shows the prompt of the AI's last review of Points for the Human in the Human box", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}/arguments`, () => HttpResponse.json({ items: [], ended_at: null })),
      http.get(`${API}/join/${TOKEN}/human-points`, () =>
        HttpResponse.json({
          text: "- (AI) Cite the 24 June order.",
          has_review_prompt: true,
          reviewed_at: "x",
        }),
      ),
      http.get(`${API}/join/${TOKEN}/human-points/review/prompt`, () =>
        HttpResponse.json({
          messages: [{ role: "system", content: "You are junior counsel reviewing notes." }],
          is_truncated: false,
        }),
      ),
    );
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    const humanBox = await screen.findByRole("region", { name: "Human advocate" });
    const prompt = within(humanBox).getByRole("button", { name: "Prompt" });
    await waitFor(() => expect(prompt).toHaveAttribute("aria-disabled", "false"));
    await userEvent.click(prompt);
    const dialog = await screen.findByRole("dialog", { name: "Prompt sent to the model" });
    expect(await within(dialog).findByText(/junior counsel reviewing notes/)).toBeInTheDocument();
  });

  it("shows everyone that the AI is arguing, and when it couldn't", async () => {
    const base: Omit<CourtArgument, "id" | "status" | "error"> = {
      author_name: "K. K. Venugopal",
      author_side: "respondent",
      text: "",
      created_at: "2026-12-05T05:12:00Z",
      has_audio: false,
      kind: "argument",
      exam_id: null,
      witness_name: null,
      is_ai: true,
      has_prompt: true,
      model_label: "Gemini 2.5 Flash Lite",
      sources: [],
    };
    useArguments(
      {
        items: [
          { ...base, id: "a", status: "arguing", error: null },
          { ...base, id: "b", status: "failed", error: "The model returned nothing. Try again." },
        ],
        ended_at: null,
        record_filename: null,
      },
      [],
    );
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    expect(await screen.findByText("The AI is arguing for K. K. Venugopal…")).toBeInTheDocument();
    expect(
      screen.getByText("The AI couldn’t argue: The model returned nothing. Try again."),
    ).toBeInTheDocument();
  });

  it("offers Prompt and Passages on each of your own earlier AI arguments (not on others')", async () => {
    const base: Omit<CourtArgument, "id" | "author_name" | "text"> = {
      author_side: "petitioner",
      created_at: "2026-12-05T05:12:00Z",
      has_audio: false,
      kind: "argument",
      exam_id: null,
      witness_name: null,
      is_ai: true,
      has_prompt: true,
      status: "made",
      error: null,
      model_label: "Gemini 2.5 Flash Lite",
      sources: [],
    };
    useArguments(
      {
        items: [
          { ...base, id: "first", author_name: "Prashant Bhushan", text: "My first AI argument." },
          { ...base, id: "theirs", author_name: "Gopal Sankaranarayanan", text: "Their AI argument." },
          { ...base, id: "second", author_name: "Prashant Bhushan", text: "My second AI argument." },
        ],
        ended_at: null,
        record_filename: null,
      },
      [],
    );
    let asked = "";
    server.use(
      http.get(`${API}/join/${TOKEN}/arguments/:id/prompt`, ({ params }) => {
        asked = String(params.id);
        return HttpResponse.json({
          messages: [{ role: "system", content: "The first prompt." }],
          is_truncated: false,
        });
      }),
    );
    renderWithClient(<ArgumentsBox token={TOKEN} viewerName="Prashant Bhushan" />);
    const list = (await screen.findByText("My first AI argument.")).closest("ol");
    if (!list) throw new Error("The arguments should be a list");
    const [first, theirs, second] = within(list).getAllByRole("listitem");
    if (!first || !theirs || !second) throw new Error("Three arguments should be listed");
    expect(within(first).getByRole("button", { name: "Prompt" })).toBeInTheDocument();
    expect(within(theirs).queryByRole("button", { name: "Prompt" })).not.toBeInTheDocument();
    expect(within(second).getByRole("button", { name: "Passages" })).toBeInTheDocument();
    await userEvent.click(within(first).getByRole("button", { name: "Prompt" }));
    const dialog = await screen.findByRole("dialog", { name: "Prompt sent to the model" });
    expect(await within(dialog).findByText(/The first prompt/)).toBeInTheDocument();
    expect(asked).toBe("first");
  });

  it("types what is dictated, records the voice, and keeps the argument with its recording", async () => {
    (window as Window).MediaRecorder = FakeRecorder;
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const sent: Sent[] = [];
    const live: string[] = [];
    useArguments(empty(), sent);
    server.use(
      http.put(`${API}/join/${TOKEN}/speaking`, async ({ request }) => {
        live.push(((await request.json()) as { text: string }).text);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithClient(<ArgumentsBox token={TOKEN} />);

    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(FakeRecognition.last?.lang).toBe("en-IN");
    // Chrome ends recognition by itself after a silence: it starts again, still listening.
    const first = FakeRecognition.last;
    act(() => first?.onend?.());
    expect(FakeRecognition.last).not.toBe(first);
    expect(screen.getByRole("button", { name: "Stop dictating" })).toBeInTheDocument();
    act(() => FakeRecognition.last?.hear("the revision excludes", false));
    expect(screen.getByText(/the revision excludes/)).toBeInTheDocument(); // still being recognised
    // The others see the words live, even those still being recognised.
    await waitFor(() => expect(live).toContain("the revision excludes"), { timeout: 2500 });
    act(() => FakeRecognition.last?.hear("The revision excludes Aadhaar as proof.", true));
    const box = screen.getByRole("textbox", { name: "Your argument" });
    expect(box).toHaveValue("The revision excludes Aadhaar as proof.");
    await userEvent.type(box, " It is arbitrary.");
    await userEvent.click(screen.getByRole("button", { name: "Save argument" }));

    expect(
      await screen.findByText("The revision excludes Aadhaar as proof. It is arbitrary."),
    ).toBeInTheDocument();
    expect(sent[0]?.text).toBe("The revision excludes Aadhaar as proof. It is arbitrary.");
    expect(sent[0]?.audio?.type).toBe("audio/webm");
    expect(screen.getByText(/Prashant Bhushan · For the petitioner/)).toBeInTheDocument();
    expect(box).toHaveValue("");
    // Saved: no more live words are sent (the server ends them with the argument).
    const sentLive = live.length;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(live).toHaveLength(sentLive);

    await userEvent.click(screen.getByRole("button", { name: "Play recording" }));
    expect(await screen.findByLabelText("Recording")).toHaveAttribute("src", expect.stringMatching(/^blob:/));
  });

  it("dictates with the Gemini live model when chosen, through the server", async () => {
    class FakeSocket {
      static last: FakeSocket | null = null;
      readyState = 1;
      binaryType = "blob";
      sent: unknown[] = [];
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(public url: string) {
        FakeSocket.last = this;
      }
      send(data: unknown) {
        this.sent.push(typeof data === "string" ? JSON.parse(data) : data);
      }
      close() {
        this.onclose?.();
      }
      say(message: object) {
        this.onmessage?.({ data: JSON.stringify(message) });
      }
    }
    vi.stubGlobal("WebSocket", Object.assign(FakeSocket, { OPEN: 1 }));
    vi.stubGlobal("AudioWorkletNode", function AudioWorkletNode() {});
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {} });
    useArguments(empty(), []);
    renderWithClient(<ArgumentsBox token={TOKEN} liveModelLabel="Gemini 3.5 Transcribe Live" />);

    // The microphone's ▾: how to dictate.
    await userEvent.click(screen.getByRole("button", { name: "How to dictate" }));
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: "Gemini 3.5 Transcribe Live (charged)" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "How to dictate" }));
    expect(screen.queryByRole("menuitemradio", { name: "Hindi" })).not.toBeInTheDocument(); // it hears any language
    await userEvent.keyboard("{Escape}");
    expect(
      within(screen.getByRole("region", { name: "Human advocate" })).getByRole("img", {
        name: /^About Human advocate/,
      }),
    ).toHaveAttribute(
      "title",
      expect.stringMatching(/Dictation by .* is charged to the Lead Judge\.$/) as string,
    );
    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    const socket = FakeSocket.last;
    expect(socket?.url).toBe(`ws://localhost/api/v1/join/${TOKEN}/live-dictation`);
    act(() => socket?.say({ type: "interim", text: "the revision" }));
    expect(screen.getByText(/the revision/)).toBeInTheDocument();
    act(() => socket?.say({ type: "final", text: "The revision excludes Aadhaar." }));
    expect(screen.getByRole("textbox", { name: "Your argument" })).toHaveValue(
      "The revision excludes Aadhaar.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Stop dictating" }));
    expect(socket?.sent.at(-1)).toEqual({ type: "stop" });
    expect(screen.getByRole("button", { name: /^(Dictate|Stop dictating)$/ })).toBeDisabled(); // writing down the last words
    act(() => socket?.close()); // the server closes once the last words are sent
    expect(screen.getByRole("button", { name: "Dictate" })).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.dictation_engine")).toBe("live");
    localStorage.removeItem("judiciary.dictation_engine");
  });

  it("dictates in Hindi when chosen", async () => {
    useArguments(empty(), []);
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    await userEvent.click(screen.getByRole("button", { name: "How to dictate" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Hindi" }));
    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(FakeRecognition.last?.lang).toBe("hi-IN");
  });

  it("saves a typed argument without a recording, and explains when the browser can't dictate", async () => {
    delete (window as Window).webkitSpeechRecognition;
    const sent: Sent[] = [];
    useArguments(empty(), sent);
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    expect(screen.getByRole("button", { name: "Dictate" })).toBeDisabled();
    expect(screen.getByText(/This browser can't take dictation/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Your argument" }), "Typed argument.");
    await userEvent.click(screen.getByRole("button", { name: "Save argument" }));
    expect(await screen.findByText("Typed argument.")).toBeInTheDocument();
    expect(sent[0]?.audio).toBeNull();
    expect(screen.queryByRole("button", { name: "Play recording" })).not.toBeInTheDocument();
  });

  it("closes once the Lead Judge has ended the hearing, naming the merged record", async () => {
    useArguments(
      {
        items: [
          {
            id: "a",
            author_name: "Surya Kant",
            author_side: "bench",
            text: "Heard.",
            created_at: "2026-12-05T05:12:00Z",
            has_audio: false,
            kind: "argument",
            exam_id: null,
            witness_name: null,
            ...MADE,
          },
        ],
        ended_at: "2026-12-05T06:00:00Z",
        record_filename: "Court Room arguments 2026-12-05 10.30 Court 1.txt",
      },
      [],
    );
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    expect(await screen.findByText(/^Hearing ended at/)).toBeInTheDocument();
    expect(screen.getByText(/merged, in time order, into Court Proceedings/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your argument" })).not.toBeInTheDocument();
  });
});

describe("ArgumentsBox for a judge", () => {
  it("lists the advocates' arguments live, highlighting and chiming for a new one; the bell mutes it", async () => {
    const played = vi.spyOn(chime, "playChime");
    const first: CourtArgument = {
      id: "a1",
      author_name: "Kapil Sibal",
      author_side: "petitioner",
      text: "My Lords, we open.",
      created_at: "2026-12-05T05:10:00Z",
      has_audio: false,
      kind: "argument",
      exam_id: null,
      witness_name: null,
      ...MADE,
    };
    useArguments({ items: [first], ended_at: null, record_filename: null }, []);
    const { queryClient } = renderWithClient(<ArgumentsBox token={TOKEN} viewerSide="bench" />);
    const section = await screen.findByRole("region", { name: "Arguments" });
    expect(await within(section).findByText("My Lords, we open.")).toBeInTheDocument();
    expect(within(section).queryByRole("textbox")).not.toBeInTheDocument(); // judges don't argue
    expect(within(section).queryByText("New argument.")).not.toBeInTheDocument(); // the first load
    expect(played).not.toHaveBeenCalled();

    // A pushed argument: highlighted, with a chime.
    act(() => {
      queryClient.setQueryData<CourtArguments>(joinKeys.arguments(TOKEN), {
        items: [
          first,
          { ...first, id: "a2", author_name: "Rakesh Dwivedi", author_side: "respondent", text: "We reply." },
        ],
        ended_at: null,
        record_filename: null,
      });
    });
    expect(await within(section).findByText("New argument.")).toBeInTheDocument();
    expect(played).toHaveBeenCalledTimes(1);

    const bell = within(section).getByRole("button", { name: "Chime is on: turn it off" });
    await userEvent.click(bell);
    expect(within(section).getByRole("button", { name: "Chime is off: turn it on" })).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.court_chime")).toBe("off");
    played.mockRestore();
  });
});
