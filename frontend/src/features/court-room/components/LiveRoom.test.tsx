import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithClient } from "@/test/render";
import { API, server } from "@/test/server";
import { emitLiveEvent, PAGE_PEER_ID } from "../liveBus";
import { LiveControls, LiveRoom, LiveRoomProvider } from "./LiveRoom";

const TOKEN = "Ab3dEfGh1jKlMnOpQrStUv";
const OTHER = "bbbbbbbb-2222-4222-8222-222222222222";

class FakeTrack {
  enabled = true;
  constructor(public kind: "audio" | "video") {}
  stop = vi.fn();
}

class FakeStream {
  tracks = [new FakeTrack("audio"), new FakeTrack("video")];
  getTracks = () => this.tracks;
  getAudioTracks = () => this.tracks.filter((track) => track.kind === "audio");
  getVideoTracks = () => this.tracks.filter((track) => track.kind === "video");
}

class FakePeerConnection {
  static all: FakePeerConnection[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: unknown = null;
  signalingState = "stable";
  connectionState = "new";
  onicecandidate: ((event: unknown) => void) | null = null;
  ontrack: ((event: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  tracks: unknown[] = [];
  closed = false;
  constructor(public config: unknown) {
    FakePeerConnection.all.push(this);
  }
  addTrack(track: unknown) {
    this.tracks.push(track);
  }
  addTransceiver() {}
  createOffer() {
    return Promise.resolve({ type: "offer", sdp: "v=0 offer" });
  }
  createAnswer() {
    return Promise.resolve({ type: "answer", sdp: "v=0 answer" });
  }
  setLocalDescription(description: { type: string; sdp: string }) {
    this.localDescription = description;
    return Promise.resolve();
  }
  setRemoteDescription(description: unknown) {
    this.remoteDescription = description;
    return Promise.resolve();
  }
  addIceCandidate() {
    return Promise.resolve();
  }
  close() {
    this.closed = true;
  }
}

function renderRoom(photos: Record<string, string> = {}) {
  return renderWithClient(
    <section aria-label="Room">
      <LiveRoomProvider token={TOKEN} voiceModelLabel="Gemini Live 1" isEnded={false}>
        <LiveControls />
        <LiveRoom viewerName="Surya Kant" viewerSide="bench" photos={photos} />
      </LiveRoomProvider>
    </section>,
  );
}

describe("LiveRoom", () => {
  beforeEach(() => {
    FakePeerConnection.all = [];
    vi.stubGlobal("RTCPeerConnection", FakePeerConnection);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(() => Promise.resolve(new FakeStream())) },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "srcObject", {
      configurable: true,
      writable: true,
      value: null,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("goes on with camera and microphone, offers to those already on, mutes, and leaves", async () => {
    const sent: { signals: unknown[]; states: unknown[]; left: boolean } = {
      signals: [],
      states: [],
      left: false,
    };
    server.use(
      http.get(`${API}/join/${TOKEN}/rtc`, () =>
        HttpResponse.json({ ice_servers: [{ urls: ["stun:stun.l.google.com:19302"] }], max_peers: 12 }),
      ),
      http.post(`${API}/join/${TOKEN}/rtc/peers`, async ({ request }) => {
        expect(await request.json()).toEqual({ peer_id: PAGE_PEER_ID, mic: true, cam: true });
        return HttpResponse.json({
          peers: [{ peer_id: OTHER, name: "Kapil Sibal", side: "petitioner", mic: true, cam: false }],
        });
      }),
      http.post(`${API}/join/${TOKEN}/rtc/signal`, async ({ request }) => {
        sent.signals.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
      http.put(`${API}/join/${TOKEN}/rtc/peers/:peer`, async ({ request }) => {
        sent.states.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${API}/join/${TOKEN}/rtc/peers/:peer`, () => {
        sent.left = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoom();
    const room = screen.getByRole("region", { name: "Room" });
    await userEvent.click(within(room).getByRole("button", { name: "Join audio and video" }));

    // Their tile (camera off: initials) and ours; an offer went to them.
    expect(await within(room).findByText("Kapil Sibal")).toBeInTheDocument();
    expect(within(room).getByText(/^Surya Kant/)).toBeInTheDocument();
    expect(within(room).getByText("(you)", { exact: false })).toBeInTheDocument();
    expect(within(room).getByText("Connecting…")).toBeInTheDocument();
    await waitFor(() =>
      expect(sent.signals).toContainEqual(
        expect.objectContaining({
          from_peer: PAGE_PEER_ID,
          to_peer: OTHER,
          description: { type: "offer", sdp: "v=0 offer" },
        }),
      ),
    );
    expect(FakePeerConnection.all[0]?.tracks).toHaveLength(2); // our microphone and camera

    // They answer; they turn their microphone off.
    await act(async () => {
      emitLiveEvent(TOKEN, {
        type: "rtc_signal",
        from_peer: OTHER,
        description: { type: "answer", sdp: "v=0 answer" },
      });
      await Promise.resolve();
    });
    expect(FakePeerConnection.all[0]?.remoteDescription).toEqual({ type: "answer", sdp: "v=0 answer" });
    act(() =>
      emitLiveEvent(TOKEN, {
        type: "rtc_peer",
        peer: { peer_id: OTHER, name: "Kapil Sibal", side: "petitioner", mic: false, cam: false },
      }),
    );

    // Our own microphone off: the others are told.
    await userEvent.click(within(room).getByRole("button", { name: "Turn your microphone off" }));
    expect(within(room).getByRole("button", { name: "Turn your microphone on" })).toBeInTheDocument();
    await waitFor(() => expect(sent.states).toContainEqual({ mic: false, cam: true }));

    // They leave; then we leave.
    act(() => emitLiveEvent(TOKEN, { type: "rtc_leave", peer_id: OTHER }));
    expect(within(room).queryByText("Kapil Sibal")).not.toBeInTheDocument();
    expect(FakePeerConnection.all[0]?.closed).toBe(true);
    await userEvent.click(within(room).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(sent.left).toBe(true));
    expect(within(room).getByRole("button", { name: "Join audio and video" })).toBeInTheDocument();
  });

  it("shows the AI advocate speaking with their photo, marked AI, and the voice can be turned off", async () => {
    server.use(
      http.get(`${API}/join/${TOKEN}/photos/:id`, () =>
        HttpResponse.arrayBuffer(new Uint8Array([137, 80, 78, 71]).buffer, {
          headers: { "Content-Type": "image/png" },
        }),
      ),
    );
    URL.createObjectURL = vi.fn(() => "blob:photo");
    URL.revokeObjectURL = vi.fn();
    renderRoom({ "Kapil Sibal": "kapil-sibal" });
    const room = screen.getByRole("region", { name: "Room" });
    // Nothing to show yet: only the controls; hovering Join audio and video explains it.
    expect(screen.queryByRole("region", { name: "Live audio and video" })).not.toBeInTheDocument();
    expect(within(room).getByRole("button", { name: "Join audio and video" })).toHaveAttribute(
      "title",
      expect.stringMatching(
        /^See and hear the bench.*everyone hears it \(voice by Gemini Live 1\)/,
      ) as string,
    );

    act(() =>
      emitLiveEvent(TOKEN, {
        type: "voice",
        voice_id: "v1",
        name: "Kapil Sibal",
        side: "petitioner",
        status: "started",
        model_label: "Gemini Live 1",
      }),
    );
    const tile = await within(room).findByRole("listitem", { name: "The AI speaking for Kapil Sibal" });
    expect(within(tile).getByText("AI speaking for Kapil Sibal")).toBeInTheDocument();
    expect(within(tile).getByText(/voice by Gemini Live 1/)).toBeInTheDocument();
    // An illustrated speaker that moves with the voice, never the advocate's likeness: their
    // photo is only a badge beside it.
    expect(within(tile).getByRole("img", { name: "Animated AI speaker" })).toBeInTheDocument();
    expect(await within(tile).findByRole("img", { name: "Kapil Sibal (photo)" })).toHaveAttribute(
      "src",
      "blob:photo",
    );
    expect(within(tile).getByText("for Kapil Sibal")).toBeInTheDocument();

    await userEvent.click(within(room).getByRole("button", { name: /voice is on: turn it off/ }));
    expect(within(room).getByRole("button", { name: /voice is off: turn it on/ })).toBeInTheDocument();
    expect(localStorage.getItem("judiciary.ai_voice")).toBe("off");
  });
});
