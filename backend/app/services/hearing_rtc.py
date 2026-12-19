"""Live audio/video in a hearing: each browser on audio/video connects straight to each other one
(WebRTC); the server only passes their connection messages along the hearing's push stream and
keeps who is on (in memory). Sound and pictures never pass through the server.

Who may go on is checked once, when going on; later messages are checked against that page's
account in memory, so they cost no database reads."""

from __future__ import annotations

import json
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import User
from app.infra.container import Services
from app.schemas.court_room import (
    RtcConfig,
    RtcIceServer,
    RtcPeer,
    RtcPeerCreate,
    RtcPeers,
    RtcPeerUpdate,
    RtcSignal,
)
from app.services.court_room import CourtRoomService
from app.services.hearing_events import hearing_hub

_HEARING_OF_TOKEN: dict[str, str] = {}  # join token -> hearing id, learnt when someone goes on


def build_rtc_config() -> RtcConfig:
    servers = [RtcIceServer(urls=list(config.RTC_STUN_URLS))]
    if config.RTC_TURN_URLS:
        servers.append(
            RtcIceServer(
                urls=list(config.RTC_TURN_URLS),
                username=config.RTC_TURN_USERNAME or None,
                credential=config.RTC_TURN_CREDENTIAL or None,
            )
        )
    return RtcConfig(ice_servers=servers, max_peers=config.RTC_MAX_PEERS)


class HearingRtcService:
    def __init__(self, services: Services) -> None:
        self.court = CourtRoomService(services)

    async def get_config(self, token: str, user: User) -> RtcConfig:
        await self.court.hearing_events(token, user)  # only those on the hearing
        return build_rtc_config()

    async def join(self, token: str, user: User, body: RtcPeerCreate) -> RtcPeers:
        record, me = await self.court.participant(token, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing.")
        hearing_id = str(record["id"])
        is_back = hearing_hub.rtc_owner(hearing_id, body.peer_id) is not None
        if not is_back and hearing_hub.rtc_peer_count(hearing_id) >= config.RTC_MAX_PEERS:
            raise AppError(
                409,
                "too_many_on_video",
                f"{config.RTC_MAX_PEERS} people are already on audio/video in this hearing.",
            )
        peer: dict[str, Any] = {
            "peer_id": body.peer_id,
            "name": me.name,
            "side": me.side,
            "user_id": user.id,
            "mic": body.mic,
            "cam": body.cam,
        }
        others = hearing_hub.rtc_join(hearing_id, peer)
        if others is None:
            raise AppError(409, "no_push_stream", "Reload the hearing page, then go on audio/video again.")
        _HEARING_OF_TOKEN[token] = hearing_id
        return RtcPeers(peers=[RtcPeer.model_validate(other) for other in others])

    async def _own_peer(self, token: str, user: User, peer_id: str) -> str:
        """The hearing id, if `peer_id` is this account's page on audio/video in it."""
        hearing_id = _HEARING_OF_TOKEN.get(token)
        if hearing_id is None:
            record, _ = await self.court.participant(token, user)
            hearing_id = str(record["id"])
        owner = hearing_hub.rtc_owner(hearing_id, peer_id)
        if owner is None:
            raise AppError(409, "not_on_video", "You aren't on audio/video in this hearing. Go on again.")
        if owner != user.id:
            raise AppError(403, "not_your_page", "That isn't your page.")
        return hearing_id

    async def update(self, token: str, user: User, peer_id: str, body: RtcPeerUpdate) -> None:
        hearing_id = await self._own_peer(token, user, peer_id)
        hearing_hub.rtc_update(hearing_id, peer_id, body.mic, body.cam)

    async def leave(self, token: str, user: User, peer_id: str) -> None:
        try:
            hearing_id = await self._own_peer(token, user, peer_id)
        except AppError:
            return  # already off
        hearing_hub.rtc_leave(hearing_id, peer_id)

    async def signal(self, token: str, user: User, body: RtcSignal) -> None:
        hearing_id = await self._own_peer(token, user, body.from_peer)
        payload: dict[str, Any] = {}
        if body.description is not None:
            payload["description"] = body.description
        if body.candidate is not None:
            payload["candidate"] = body.candidate
        if not payload:
            raise AppError(422, "empty_signal", "Send a description or a candidate.")
        if len(json.dumps(payload)) > config.RTC_SIGNAL_MAX_CHARS:
            raise AppError(413, "signal_too_large", "That connection message is too large.")
        if not hearing_hub.rtc_signal(hearing_id, body.from_peer, body.to_peer, payload):
            raise AppError(404, "peer_gone", "They have left audio/video.")
