import { useCallback, useEffect, useRef, useState } from "react";
import { joinApi, type RtcConfig, type RtcPeer } from "@/features/join/api";
import { PAGE_PEER_ID, useLiveEvents, type LiveEvent } from "./liveBus";

/** Someone else on audio/video: who they are, whether their microphone and camera are on, and
 *  what their browser sends (null until it arrives). */
export type RemotePeer = RtcPeer & { stream: MediaStream | null; isConnecting: boolean };

type Connection = {
  pc: RTCPeerConnection;
  pendingCandidates: RTCIceCandidateInit[];
  isMakingOffer: boolean;
};

export type LiveRoom = {
  isOn: boolean;
  isStarting: boolean;
  error: string | null;
  local: MediaStream | null;
  hasMic: boolean;
  hasCam: boolean;
  isMicOn: boolean;
  isCamOn: boolean;
  peers: RemotePeer[];
  start: () => Promise<void>;
  stop: () => Promise<void>;
  toggleMic: () => void;
  toggleCam: () => void;
};

async function getMedia(): Promise<MediaStream | null> {
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (!devices?.getUserMedia) return null;
  try {
    return await devices.getUserMedia({ audio: true, video: { width: 640, height: 360 } });
  } catch {
    try {
      return await devices.getUserMedia({ audio: true }); // no camera, or it was refused
    } catch {
      return null; // neither: watch and listen only
    }
  }
}

function describeMediaError(stream: MediaStream | null): string | null {
  if (stream) return null;
  return "Your microphone and camera aren't available (refused, or none): you can see and hear the others.";
}

/**
 * Live audio/video for one hearing page: each browser on audio/video connects straight to each
 * other one (WebRTC). The server passes the connection messages along the hearing's push stream
 * and tells everyone who comes and goes; sound and pictures never pass through it.
 *
 * The one who goes on later offers to those already on; if two offer to each other at once, the
 * page with the lower id gives way.
 */
export function useLiveRoom(token: string): LiveRoom {
  const [isOn, setIsOn] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(true);
  const [peers, setPeers] = useState<RemotePeer[]>([]);
  const connections = useRef(new Map<string, Connection>());
  const config = useRef<RtcConfig | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const isOnRef = useRef(false);
  const state = useRef({ mic: true, cam: true });

  const setPeer = useCallback(
    (peerId: string, change: (peer: RemotePeer | undefined) => RemotePeer | null) => {
      setPeers((current) => {
        const existing = current.find((peer) => peer.peer_id === peerId);
        const next = change(existing);
        const others = current.filter((peer) => peer.peer_id !== peerId);
        return next ? [...others, next].sort((a, b) => a.name.localeCompare(b.name)) : others;
      });
    },
    [],
  );

  const closeConnection = useCallback((peerId: string) => {
    const connection = connections.current.get(peerId);
    if (connection) {
      connection.pc.close();
      connections.current.delete(peerId);
    }
  }, []);

  const signal = useCallback(
    (
      toPeer: string,
      payload: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
    ) => {
      const body = {
        from_peer: PAGE_PEER_ID,
        to_peer: toPeer,
        description: payload.description
          ? { type: payload.description.type, sdp: payload.description.sdp ?? "" }
          : null,
        candidate: payload.candidate
          ? {
              candidate: payload.candidate.candidate ?? "",
              sdpMid: payload.candidate.sdpMid ?? null,
              sdpMLineIndex: payload.candidate.sdpMLineIndex ?? null,
              usernameFragment: payload.candidate.usernameFragment ?? null,
            }
          : null,
      };
      void joinApi.rtcSignal(token, body).catch(() => undefined); // a peer that left: nothing to do
    },
    [token],
  );

  const connect = useCallback(
    (peerId: string): Connection => {
      closeConnection(peerId);
      const iceServers: RTCIceServer[] = (config.current?.ice_servers ?? []).map((server) => ({
        urls: server.urls,
        ...(server.username ? { username: server.username } : {}),
        ...(server.credential ? { credential: server.credential } : {}),
      }));
      const pc = new RTCPeerConnection({ iceServers });
      const connection: Connection = { pc, pendingCandidates: [], isMakingOffer: false };
      connections.current.set(peerId, connection);
      const stream = localRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }
      // Always ask for their sound and picture, even with nothing of our own to send.
      if (!stream?.getAudioTracks().length) pc.addTransceiver("audio", { direction: "recvonly" });
      if (!stream?.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
      pc.onicecandidate = (event) => {
        if (event.candidate) signal(peerId, { candidate: event.candidate.toJSON() });
      };
      pc.ontrack = (event) => {
        const [remote] = event.streams;
        const received = remote ?? new MediaStream([event.track]);
        setPeer(peerId, (peer) => (peer ? { ...peer, stream: received, isConnecting: false } : null));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") {
          setPeer(peerId, (peer) => (peer ? { ...peer, isConnecting: false, stream: null } : null));
        }
      };
      return connection;
    },
    [closeConnection, setPeer, signal],
  );

  const offerTo = useCallback(
    async (peerId: string) => {
      const connection = connect(peerId);
      try {
        connection.isMakingOffer = true;
        await connection.pc.setLocalDescription(await connection.pc.createOffer());
        if (connection.pc.localDescription) signal(peerId, { description: connection.pc.localDescription });
      } finally {
        connection.isMakingOffer = false;
      }
    },
    [connect, signal],
  );

  const onSignal = useCallback(
    async (event: Extract<LiveEvent, { type: "rtc_signal" }>) => {
      const peerId = event.from_peer;
      if (event.description) {
        const description = event.description as RTCSessionDescriptionInit;
        let connection = connections.current.get(peerId);
        if (description.type === "offer") {
          const isCollision =
            connection && (connection.isMakingOffer || connection.pc.signalingState !== "stable");
          if (isCollision && PAGE_PEER_ID > peerId) return; // ours wins: they give way
          connection = connect(peerId); // a fresh connection for their offer
          await connection.pc.setRemoteDescription(description);
          await connection.pc.setLocalDescription(await connection.pc.createAnswer());
          if (connection.pc.localDescription) signal(peerId, { description: connection.pc.localDescription });
        } else if (connection) {
          await connection.pc.setRemoteDescription(description);
        }
        if (connection) {
          for (const candidate of connection.pendingCandidates.splice(0)) {
            await connection.pc.addIceCandidate(candidate).catch(() => undefined);
          }
        }
      }
      if (event.candidate) {
        const connection = connections.current.get(peerId);
        const candidate = event.candidate as RTCIceCandidateInit;
        if (!connection) return;
        if (connection.pc.remoteDescription) {
          await connection.pc.addIceCandidate(candidate).catch(() => undefined);
        } else {
          connection.pendingCandidates.push(candidate);
        }
      }
    },
    [connect, signal],
  );

  const goOn = useCallback(async () => {
    config.current ??= await joinApi.rtcConfig(token);
    const { peers: others } = await joinApi.rtcJoin(token, {
      peer_id: PAGE_PEER_ID,
      mic: state.current.mic,
      cam: state.current.cam,
    });
    setPeers(others.map((peer) => ({ ...peer, stream: null, isConnecting: true })));
    await Promise.all(others.map((peer) => offerTo(peer.peer_id)));
  }, [offerTo, token]);

  useLiveEvents(token, (event) => {
    if (!isOnRef.current) return;
    switch (event.type) {
      case "hello": // the push stream reconnected: the server forgot us; go on again
        connections.current.forEach((_, peerId) => closeConnection(peerId));
        void goOn().catch(() => setError("Lost the audio/video connection. Leave and go on again."));
        break;
      case "rtc_peer":
        if (event.peer.peer_id === PAGE_PEER_ID) break;
        setPeer(event.peer.peer_id, (peer) =>
          peer ? { ...peer, ...event.peer } : { ...event.peer, stream: null, isConnecting: true },
        );
        break;
      case "rtc_leave":
        closeConnection(event.peer_id);
        setPeer(event.peer_id, () => null);
        break;
      case "rtc_signal":
        void onSignal(event).catch(() => undefined);
        break;
      default:
        break;
    }
  });

  const start = useCallback(async () => {
    if (isOnRef.current || isStarting) return;
    setIsStarting(true);
    setError(null);
    const stream = await getMedia();
    localRef.current = stream;
    setLocal(stream);
    state.current = {
      mic: Boolean(stream?.getAudioTracks().length),
      cam: Boolean(stream?.getVideoTracks().length),
    };
    setIsMicOn(state.current.mic);
    setIsCamOn(state.current.cam);
    setError(describeMediaError(stream));
    try {
      isOnRef.current = true;
      await goOn();
      setIsOn(true);
    } catch (failure) {
      isOnRef.current = false;
      stream?.getTracks().forEach((track) => track.stop());
      localRef.current = null;
      setLocal(null);
      const detail = (failure as { message?: string }).message;
      setError(detail ?? "Couldn't go on audio/video. Try again.");
    } finally {
      setIsStarting(false);
    }
  }, [goOn, isStarting]);

  const stop = useCallback(async () => {
    isOnRef.current = false;
    connections.current.forEach((_, peerId) => closeConnection(peerId));
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocal(null);
    setPeers([]);
    setIsOn(false);
    await joinApi.rtcLeave(token, PAGE_PEER_ID).catch(() => undefined);
  }, [closeConnection, token]);

  const sendState = useCallback(() => {
    void joinApi.rtcUpdate(token, PAGE_PEER_ID, state.current).catch(() => undefined);
  }, [token]);

  const toggleMic = useCallback(() => {
    const tracks = localRef.current?.getAudioTracks() ?? [];
    if (!tracks.length) return;
    state.current.mic = !state.current.mic;
    tracks.forEach((track) => (track.enabled = state.current.mic));
    setIsMicOn(state.current.mic);
    sendState();
  }, [sendState]);

  const toggleCam = useCallback(() => {
    const tracks = localRef.current?.getVideoTracks() ?? [];
    if (!tracks.length) return;
    state.current.cam = !state.current.cam;
    tracks.forEach((track) => (track.enabled = state.current.cam));
    setIsCamOn(state.current.cam);
    sendState();
  }, [sendState]);

  // Leaving the page: off audio/video (the server also notices the push stream closing).
  useEffect(
    () => () => {
      if (!isOnRef.current) return;
      isOnRef.current = false;
      connections.current.forEach((connection) => connection.pc.close());
      connections.current.clear();
      localRef.current?.getTracks().forEach((track) => track.stop());
      void joinApi.rtcLeave(token, PAGE_PEER_ID).catch(() => undefined);
    },
    [token],
  );

  return {
    isOn,
    isStarting,
    error,
    local,
    hasMic: Boolean(local?.getAudioTracks().length),
    hasCam: Boolean(local?.getVideoTracks().length),
    isMicOn,
    isCamOn,
    peers,
    start,
    stop,
    toggleMic,
    toggleCam,
  };
}
