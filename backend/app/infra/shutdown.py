"""End long-lived streams when the server is told to stop.

uvicorn waits for every open response to finish before it stops (and before a --reload
restarts it). A Court Room push stream never finishes by itself, so without this a code change
during development, or Ctrl+C, hangs on "Waiting for connections to close"."""

from __future__ import annotations

import signal
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from types import FrameType
from typing import Any

# The signals uvicorn stops on (SIGBREAK is Windows' Ctrl+Break).
STOP_SIGNALS: tuple[int, ...] = tuple(
    sig for sig in (getattr(signal, name, None) for name in ("SIGINT", "SIGTERM", "SIGBREAK")) if sig is not None
)


@contextmanager
def ending_streams_on_exit(close_streams: Callable[[], None]) -> Iterator[None]:
    """While the app runs, call `close_streams` first whenever a stop signal arrives, then the
    server's own handler. Must start after the server set its handlers (the app's lifespan is):
    uvicorn sets them before it loads the app. `close_streams` runs inside a signal handler, so
    it must only set flags. Off the main thread (tests) it does nothing."""
    if threading.current_thread() is not threading.main_thread():
        yield
        return
    previous: dict[int, Any] = {}
    for sig in STOP_SIGNALS:
        handler = signal.getsignal(sig)
        if not callable(handler):  # the default or ignored: nothing of the server's to chain
            continue

        def chained(signum: int, frame: FrameType | None, server_handler: Any = handler) -> None:
            close_streams()
            server_handler(signum, frame)

        previous[sig] = handler
        signal.signal(sig, chained)
    try:
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)
