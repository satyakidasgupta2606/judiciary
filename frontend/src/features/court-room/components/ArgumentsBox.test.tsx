import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourtArguments } from "@/features/join/api";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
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

const empty = (): CourtArguments => ({ items: [], ended_at: null, record_filename: null });

describe("ArgumentsBox", () => {
  it("types what is dictated, records the voice, and keeps the argument with its recording", async () => {
    (window as Window).MediaRecorder = FakeRecorder;
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const sent: Sent[] = [];
    useArguments(empty(), sent);
    renderWithClient(<ArgumentsBox token={TOKEN} />);

    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(FakeRecognition.last?.lang).toBe("en-IN");
    // Chrome ends recognition by itself after a silence: it starts again, still listening.
    const first = FakeRecognition.last;
    act(() => first?.onend?.());
    expect(FakeRecognition.last).not.toBe(first);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    act(() => FakeRecognition.last?.hear("the revision excludes", false));
    expect(screen.getByText(/the revision excludes/)).toBeInTheDocument(); // still being recognised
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

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Dictate with" }), "live");
    expect(screen.queryByRole("combobox", { name: "Speaking in" })).not.toBeInTheDocument();
    expect(screen.getByText(/charged to the Lead Judge/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    const socket = FakeSocket.last;
    expect(socket?.url).toBe(`ws://localhost/api/v1/join/${TOKEN}/live-dictation`);
    act(() => socket?.say({ type: "interim", text: "the revision" }));
    expect(screen.getByText(/the revision/)).toBeInTheDocument();
    act(() => socket?.say({ type: "final", text: "The revision excludes Aadhaar." }));
    expect(screen.getByRole("textbox", { name: "Your argument" })).toHaveValue(
      "The revision excludes Aadhaar.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(socket?.sent.at(-1)).toEqual({ type: "stop" });
    expect(screen.getAllByText("Writing down the last words…").length).toBeGreaterThan(0);
    act(() => socket?.close()); // the server closes once the last words are sent
    expect(screen.getByRole("button", { name: "Dictate" })).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.dictation_engine")).toBe("live");
    localStorage.removeItem("judiciary.dictation_engine");
  });

  it("dictates in Hindi when chosen", async () => {
    useArguments(empty(), []);
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Speaking in" }), "hi-IN");
    await userEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(FakeRecognition.last?.lang).toBe("hi-IN");
  });

  it("saves a typed argument without a recording, and explains when the browser can't dictate", async () => {
    delete (window as Window).webkitSpeechRecognition;
    const sent: Sent[] = [];
    useArguments(empty(), sent);
    renderWithClient(<ArgumentsBox token={TOKEN} />);
    expect(screen.getByRole("button", { name: "Dictate" })).toHaveAttribute("aria-disabled", "true");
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
