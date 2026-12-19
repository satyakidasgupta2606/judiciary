import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { joinApi } from "@/features/join/api";
import { Button } from "@/shared/components/Button";
import { Icon } from "@/shared/components/Icon";
import { IconButton } from "@/shared/components/IconButton";
import { cn } from "@/shared/lib/cn";
import { useAiVoice, type AiVoice } from "../useAiVoice";
import { useLiveRoom, type RemotePeer } from "../useLiveRoom";

const SIDE_LABEL: Record<string, string> = {
  bench: "Bench",
  petitioner: "For the petitioner",
  respondent: "For the respondent",
};

function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  return (
    words.length > 1 ? `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}` : (words[0] ?? "?").slice(0, 2)
  ).toUpperCase();
}

/** One person's picture: their video, or (camera off, or none) their initials. Their sound plays
 *  from the video element either way (muted for oneself). */
function VideoTile({
  name,
  side,
  stream,
  isSelf = false,
  isMicOn,
  isCamOn,
  note,
}: {
  name: string;
  side: string;
  stream: MediaStream | null;
  isSelf?: boolean;
  isMicOn: boolean;
  isCamOn: boolean;
  note?: string | undefined;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream;
  }, [stream]);
  const hasVideo = Boolean(stream?.getVideoTracks().length) && isCamOn;
  return (
    <li className="relative aspect-video overflow-hidden rounded-medium bg-inverse-surface text-inverse-on-surface">
      <video
        ref={video}
        autoPlay
        playsInline
        muted={isSelf}
        aria-label={`${name}'s video`}
        className={cn("size-full object-cover", isSelf && "-scale-x-100", !hasVideo && "invisible absolute")}
      />
      {hasVideo ? null : (
        <div className="flex size-full items-center justify-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-primary-container text-title-large text-on-primary-container">
            {initials(name)}
          </span>
        </div>
      )}
      <div className="from-black/70 text-white absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t to-transparent px-2 pt-6 pb-1.5">
        {isMicOn ? null : <Icon name="micOff" className="size-4 shrink-0" />}
        <span className="truncate text-label-large">
          {name}
          {isSelf ? " (you)" : ""}
        </span>
        <span className="truncate text-label-small opacity-80">· {SIDE_LABEL[side] ?? side}</span>
      </div>
      {note ? (
        <span className="bg-black/60 text-white absolute top-2 left-2 rounded-small px-2 py-0.5 text-label-small">
          {note}
        </span>
      ) : null}
    </li>
  );
}

/** The AI advocate speaking for someone: their photo (from Master -> Advocates), gently moving
 *  and lit with the voice's loudness, always marked as the AI. Not a video of them. */
function AiTile({
  token,
  voice,
  photoId,
  isSoundOn,
}: {
  token: string;
  voice: AiVoice;
  photoId: string | undefined;
  isSoundOn: boolean;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    if (!photoId) return;
    const controller = new AbortController();
    let url: string | null = null;
    void joinApi
      .advocatePhoto(token, photoId, controller.signal)
      .then(({ blob }) => {
        url = URL.createObjectURL(blob);
        setPhoto(url);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [token, photoId]);
  const level = { "--level": voice.level.toFixed(2) } as CSSProperties;
  return (
    <li
      style={level}
      aria-label={`The AI speaking for ${voice.name}`}
      className="relative aspect-video overflow-hidden rounded-medium bg-inverse-surface text-inverse-on-surface"
    >
      <div className="flex size-full items-center justify-center">
        <div className="relative size-[min(70%,9rem)]">
          {/* A glow that follows the voice. */}
          <span
            aria-hidden="true"
            className="absolute -inset-2 rounded-full bg-primary opacity-[calc(0.15+var(--level)*0.85)] blur-md"
          />
          {photo ? (
            <img
              src={photo}
              alt={`${voice.name} (photo; the AI is speaking for them)`}
              className="relative size-full scale-[calc(1+var(--level)*0.06)] rounded-full object-cover transition-transform duration-100 motion-reduce:scale-100 motion-reduce:transition-none"
            />
          ) : (
            <span className="text-display-small relative flex size-full scale-[calc(1+var(--level)*0.06)] items-center justify-center rounded-full bg-primary-container text-on-primary-container transition-transform duration-100 motion-reduce:scale-100 motion-reduce:transition-none">
              {initials(voice.name)}
            </span>
          )}
        </div>
      </div>
      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-small bg-primary px-2 py-0.5 text-label-medium font-semibold text-on-primary">
        <Icon name="smartToy" className="size-4" />
        AI speaking for {voice.name}
      </span>
      <div className="from-black/70 text-white absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t to-transparent px-2 pt-6 pb-1.5">
        {isSoundOn ? null : <Icon name="volumeOff" className="size-4 shrink-0" />}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-label-large">{voice.name}</span>
          <span className="truncate text-label-small opacity-80">
            {SIDE_LABEL[voice.side]}
            {voice.modelLabel ? ` · voice by ${voice.modelLabel}` : ""}
          </span>
        </span>
      </div>
      {voice.failed ? (
        <p className="absolute inset-x-2 top-10 rounded-small bg-error px-2 py-1 text-label-medium text-on-error">
          {voice.failed}
        </p>
      ) : null}
    </li>
  );
}

type LiveRoomState = {
  token: string;
  room: ReturnType<typeof useLiveRoom>;
  voice: ReturnType<typeof useAiVoice>;
  voiceModelLabel: string | null;
  isEnded: boolean;
};

const LiveRoomContext = createContext<LiveRoomState | null>(null);

/**
 * Live audio and video for a remote hearing, shared by the page: the controls sit beside the AI
 * and the microphone in the message boxes (`LiveControls`), the tiles in `LiveRoom`.
 */
export function LiveRoomProvider({
  token,
  voiceModelLabel,
  isEnded,
  children,
}: {
  token: string;
  voiceModelLabel: string | null;
  isEnded: boolean;
  children: ReactNode;
}) {
  const room = useLiveRoom(token);
  const voice = useAiVoice(token);
  return (
    <LiveRoomContext.Provider value={{ token, room, voice, voiceModelLabel, isEnded }}>
      {children}
    </LiveRoomContext.Provider>
  );
}

/** What Join audio and video does, shown on hover. */
function describeLiveRoom(voiceModelLabel: string | null): string {
  return (
    "See and hear the bench and the advocates: press Join audio and video (your browser asks for your " +
    "camera and microphone; without them you can still see and hear the others). Turn your own " +
    "microphone or camera off at any time." +
    (voiceModelLabel
      ? ` When the AI argues or answers for an advocate, everyone hears it (voice by ${voiceModelLabel}) and sees the advocate's photo, marked AI.`
      : "")
  );
}

/** The AI's voice on/off, then Join audio and video (or, once on: microphone, camera, Leave).
 *  Nothing outside a `LiveRoomProvider`. */
export function LiveControls() {
  const live = useContext(LiveRoomContext);
  if (!live) return null;
  const { room, voice } = live;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <IconButton
        icon={voice.isOn ? "volumeUp" : "volumeOff"}
        label={
          voice.isOn
            ? "The AI advocate's voice is on: turn it off"
            : "The AI advocate's voice is off: turn it on"
        }
        aria-pressed={!voice.isOn}
        onClick={voice.toggle}
      />
      {room.isOn ? (
        <>
          <IconButton
            icon={room.isMicOn ? "mic" : "micOff"}
            label={room.isMicOn ? "Turn your microphone off" : "Turn your microphone on"}
            aria-pressed={!room.isMicOn}
            disabled={!room.hasMic}
            onClick={room.toggleMic}
          />
          <IconButton
            icon={room.isCamOn ? "videocam" : "videocamOff"}
            label={room.isCamOn ? "Turn your camera off" : "Turn your camera on"}
            aria-pressed={!room.isCamOn}
            disabled={!room.hasCam}
            onClick={room.toggleCam}
          />
          <Button type="button" variant="tonal" icon="callEnd" onClick={() => void room.stop()}>
            Leave
          </Button>
        </>
      ) : (
        <Button
          type="button"
          icon="videoCall"
          isLoading={room.isStarting}
          disabledReason={live.isEnded ? "The hearing has ended" : null}
          title={live.isEnded ? undefined : describeLiveRoom(live.voiceModelLabel)}
          onClick={() => void room.start()}
        >
          Join audio and video
        </Button>
      )}
    </div>
  );
}

/**
 * The live tiles: anyone on the hearing who has joined with camera and microphone, and the AI
 * advocate's photo (marked AI) while its words are read aloud. Shown only when there is
 * something to show.
 */
export function LiveRoom({
  viewerName,
  viewerSide,
  photos,
}: {
  viewerName: string;
  viewerSide: string;
  photos: Record<string, string>;
}) {
  const live = useContext(LiveRoomContext);
  if (!live) return null;
  const { token, room, voice } = live;
  const isEmpty = !room.isOn && !voice.voices.length;
  if (isEmpty && !room.error && !voice.isTapNeeded) return null;
  return (
    <section aria-label="Live audio and video" className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-title-small text-on-surface">
        <Icon name="videoCall" className="size-5 text-on-surface-variant" />
        Live audio and video
        {room.isOn ? (
          <span className="text-body-small text-on-surface-variant">
            {room.peers.length ? `· ${String(room.peers.length + 1)} on` : "· waiting for others"}
          </span>
        ) : null}
      </h3>
      {room.error ? <p className="text-body-small text-error">{room.error}</p> : null}
      {voice.isTapNeeded ? (
        <div>
          <Button variant="tonal" icon="volumeUp" onClick={voice.resume}>
            Tap to hear the AI advocate
          </Button>
        </div>
      ) : null}
      {isEmpty ? null : (
        <ul className="grid grid-cols-1 gap-2 medium:grid-cols-2 expanded:grid-cols-3">
          {voice.voices.map((item) => (
            <AiTile
              key={item.voiceId}
              token={token}
              voice={item}
              photoId={photos[item.name]}
              isSoundOn={voice.isOn}
            />
          ))}
          {room.isOn ? (
            <VideoTile
              name={viewerName}
              side={viewerSide}
              stream={room.local}
              isSelf
              isMicOn={room.isMicOn}
              isCamOn={room.isCamOn}
            />
          ) : null}
          {room.peers.map((peer: RemotePeer) => (
            <VideoTile
              key={peer.peer_id}
              name={peer.name}
              side={peer.side}
              stream={peer.stream}
              isMicOn={peer.mic}
              isCamOn={peer.cam}
              note={peer.isConnecting && !peer.stream ? "Connecting…" : undefined}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
