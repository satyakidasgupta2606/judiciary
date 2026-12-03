"""Case files and FAISS indexes on the local disk, under DOCUMENTS_ROOT.

Keys are relative POSIX paths ('supreme-court/wp-c-640-2025/documents/acts/RP Act.pdf').
Every key is resolved inside the root, so a crafted key cannot reach other files.
File I/O is blocking, so each call runs via asyncio.to_thread and never blocks
the event loop. Writes go to a temporary file first and are then renamed over
the target, so a reader never sees half a file.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import shutil
import tempfile
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Protocol

from app import config


@dataclass(frozen=True)
class BlobInfo:
    name: str  # key relative to the root
    size: int
    generation: int  # modification time in ns; changes whenever the file is rewritten


class BlobStore(Protocol):
    async def put(self, path: str, data: bytes, content_type: str) -> None: ...
    async def put_file(self, path: str, file: BinaryIO, content_type: str) -> None: ...
    async def get(self, path: str) -> bytes | None: ...
    def stream(self, path: str) -> AsyncIterator[bytes]: ...
    async def get_generation(self, path: str) -> int | None: ...
    async def delete(self, path: str) -> None: ...
    async def list_blobs(self, prefix: str) -> list[BlobInfo]: ...
    async def list_folders(self, prefix: str) -> list[str]: ...
    async def make_folder(self, path: str) -> bool: ...
    async def move_folder(self, source: str, target: str) -> None: ...


class PathOutsideRootError(ValueError):
    pass


class LocalBlobStore:
    def __init__(self, root: Path) -> None:
        self._root = root.resolve()

    @property
    def root(self) -> Path:
        return self._root

    def _resolve(self, key: str) -> Path:
        path = (self._root / key).resolve()
        if path != self._root and self._root not in path.parents:
            raise PathOutsideRootError(key)
        return path

    def _write_atomically(self, path: Path, write: Callable[[BinaryIO], object]) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=".upload-", suffix=".tmp")
        try:
            with os.fdopen(handle, "wb") as target:
                write(target)
            os.replace(temporary, path)
        except BaseException:
            with contextlib.suppress(FileNotFoundError):
                os.remove(temporary)
            raise

    async def put(self, path: str, data: bytes, content_type: str) -> None:  # noqa: ARG002
        target = self._resolve(path)
        await asyncio.to_thread(self._write_atomically, target, lambda handle: handle.write(data))

    async def put_file(self, path: str, file: BinaryIO, content_type: str) -> None:  # noqa: ARG002
        """Copy from a (spooled) upload without reading it into memory."""
        target = self._resolve(path)

        def _copy(handle: BinaryIO) -> None:
            file.seek(0)
            shutil.copyfileobj(file, handle, config.COPY_CHUNK_BYTES)

        await asyncio.to_thread(self._write_atomically, target, _copy)

    async def get(self, path: str) -> bytes | None:
        target = self._resolve(path)
        try:
            return await asyncio.to_thread(target.read_bytes)
        except (FileNotFoundError, IsADirectoryError):
            return None

    async def stream(self, path: str) -> AsyncIterator[bytes]:
        """Yield the file in 1 MB pieces (never the whole file in memory)."""
        reader = await asyncio.to_thread(self._resolve(path).open, "rb")
        try:
            while chunk := await asyncio.to_thread(reader.read, config.STREAM_CHUNK_BYTES):
                yield chunk
        finally:
            await asyncio.to_thread(reader.close)

    async def get_generation(self, path: str) -> int | None:
        target = self._resolve(path)
        try:
            stat = await asyncio.to_thread(target.stat)
        except FileNotFoundError:
            return None
        return stat.st_mtime_ns if target.is_file() else None

    async def delete(self, path: str) -> None:
        target = self._resolve(path)
        with contextlib.suppress(FileNotFoundError):
            await asyncio.to_thread(target.unlink)

    async def list_blobs(self, prefix: str) -> list[BlobInfo]:
        """Files under a folder, recursively; hidden and temporary files are skipped."""
        folder = self._resolve(prefix)

        def _list() -> list[BlobInfo]:
            if not folder.is_dir():
                return []
            found = []
            for path in folder.rglob("*"):
                if path.is_file() and not path.name.startswith("."):
                    stat = path.stat()
                    found.append(BlobInfo(path.relative_to(self._root).as_posix(), stat.st_size, stat.st_mtime_ns))
            return sorted(found, key=lambda blob: blob.name)

        return await asyncio.to_thread(_list)

    async def list_folders(self, prefix: str) -> list[str]:
        """Names of the folders directly inside a folder (not recursive)."""
        folder = self._resolve(prefix)

        def _list() -> list[str]:
            if not folder.is_dir():
                return []
            return sorted(path.name for path in folder.iterdir() if path.is_dir() and not path.name.startswith("."))

        return await asyncio.to_thread(_list)

    async def make_folder(self, path: str) -> bool:
        """Create a folder (and its parents); False if it already existed."""
        target = self._resolve(path)

        def _make() -> bool:
            if target.is_dir():
                return False
            target.mkdir(parents=True)
            return True

        return await asyncio.to_thread(_make)

    async def move_folder(self, source: str, target: str) -> None:
        """Rename a folder; the target must not exist yet."""
        source_path, target_path = self._resolve(source), self._resolve(target)

        def _move() -> None:
            if not source_path.is_dir():
                return
            if target_path.exists():
                raise FileExistsError(target)
            target_path.parent.mkdir(parents=True, exist_ok=True)
            source_path.rename(target_path)

        await asyncio.to_thread(_move)
