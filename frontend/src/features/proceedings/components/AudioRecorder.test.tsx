import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, META, server } from "@/test/server";
import { getAudioType } from "../audioFile";
import { AudioRecorder } from "./AudioRecorder";

describe("getAudioType", () => {
  it("goes by the type, else the extension", () => {
    expect(getAudioType(new File(["x"], "hearing.mp3", { type: "audio/mpeg" }))).toBe("audio/mpeg");
    expect(getAudioType(new File(["x"], "Hearing 10 July.M4A", { type: "" }))).toBe("audio/mp4");
    expect(getAudioType(new File(["x"], "day.m4a", { type: "audio/x-m4a" }))).toBe("audio/x-m4a");
    expect(getAudioType(new File(["x"], "notes.pdf", { type: "application/pdf" }))).toBeNull();
  });
});

describe("AudioRecorder upload", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:audio", revokeObjectURL: () => undefined }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("transcribes an uploaded file under its own name", async () => {
    const user = userEvent.setup({ applyAccept: false });
    let sent: { name: string; type: string; hasSpeakers: string | null } | null = null;
    server.use(
      http.get(`${API}/meta`, () =>
        HttpResponse.json({ ...META, transcribe_model_label: "Gemini 3.5 Transcribe" }),
      ),
      http.post(`${API}/cases/c1/transcriptions`, async ({ request }) => {
        const form = await request.formData();
        const audio = form.get("audio") as File;
        sent = { name: audio.name, type: audio.type, hasSpeakers: form.get("has_speakers") as string | null };
        return HttpResponse.json({
          text: "Speaker 1: May it please the court.",
          model_label: "Gemini 3.5 Transcribe",
          has_speakers: true,
        });
      }),
    );
    renderWithClient(<AudioRecorder caseId="c1" />);

    await user.upload(
      screen.getByLabelText("Audio file to transcribe"),
      new File(["notes"], "notes.pdf", { type: "application/pdf" }),
    );
    expect(screen.getByText(/isn't an audio file the server takes/)).toBeInTheDocument();

    await user.upload(
      screen.getByLabelText("Audio file to transcribe"),
      new File(["audio bytes"], "Hearing 10 July.m4a", { type: "" }),
    );
    expect(screen.getByText("Hearing 10 July.m4a")).toBeInTheDocument();
    expect(screen.queryByText(/isn't an audio file/)).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Transcribe file" }));
    expect(await screen.findByDisplayValue("Speaker 1: May it please the court.")).toBeInTheDocument();
    expect(sent).toEqual({ name: "Hearing 10 July.m4a", type: "audio/mp4", hasSpeakers: "true" });
  });
});
