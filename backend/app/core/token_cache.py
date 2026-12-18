"""Firebase ID tokens already verified, so the same token isn't verified again on every request.

A browser sends the same token with each request for up to an hour; verifying it each time may
call www.googleapis.com from many threads at once ("Connection pool is full" warnings)."""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from collections.abc import Callable


class VerifiedTokenCache:
    """Claims by token, kept for `max_age_seconds` and never past the token's own expiry."""

    def __init__(
        self,
        verify: Callable[[str], dict[str, object]],
        *,
        max_age_seconds: float,
        max_size: int,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._verify = verify
        self._max_age_seconds = max_age_seconds
        self._max_size = max_size
        self._clock = clock
        self._entries: OrderedDict[str, tuple[float, dict[str, object]]] = OrderedDict()
        self._lock = threading.Lock()  # called from FastAPI's threadpool

    def __call__(self, token: str) -> dict[str, object]:
        now = self._clock()
        with self._lock:
            entry = self._entries.get(token)
            if entry is not None and entry[0] > now:
                return dict(entry[1])
        claims = self._verify(token)  # raises for a bad token: nothing is kept
        expires_at = now + self._max_age_seconds
        token_expiry = claims.get("exp")
        if isinstance(token_expiry, int | float):
            expires_at = min(expires_at, float(token_expiry))
        with self._lock:
            self._entries[token] = (expires_at, dict(claims))
            self._entries.move_to_end(token)
            while len(self._entries) > self._max_size:
                self._entries.popitem(last=False)
        return claims
