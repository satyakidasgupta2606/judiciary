"""Export a Firestore database to readable JSON, with a schema worked out from the data.

Firestore has no fixed schema, so the schema here describes what the documents actually hold:
for each collection (subcollections included, e.g. threads/{id}/turns), every field with its
type(s) and how many documents have it. It lists field names and types only, never values.

Usage (from backend/, with backend/.env set up as for the API):
    python -m scripts.export_firestore                         # everything, this app's project
    python -m scripts.export_firestore --schema-only           # schema.md/json only, no data
    python -m scripts.export_firestore --collections cases,threads
    python -m scripts.export_firestore --credentials old-project-key.json   # e.g. the Streamlit project

Writes backend/firestore-export/<project>-<UTC time>/:
    schema.md     fields per collection, readable
    schema.json   the same, for tools
    data/<collection path>.json   one file per collection: [{"id", "path", "data"}, ...]

Only reads. The data files hold your users' and cases' information: keep them private
(firestore-export/ is git-, docker- and gcloud-ignored).
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

EXPORT_ROOT = Path(__file__).resolve().parents[1] / "firestore-export"


@dataclass
class FieldStats:
    types: Counter[str] = field(default_factory=Counter)
    count: int = 0  # documents that have this field


@dataclass
class CollectionStats:
    document_count: int = 0
    fields: dict[str, FieldStats] = field(default_factory=lambda: defaultdict(FieldStats))


@dataclass
class Export:
    schema: dict[str, CollectionStats] = field(default_factory=lambda: defaultdict(CollectionStats))
    data: dict[str, list[dict[str, Any]]] = field(default_factory=lambda: defaultdict(list))


def type_name(value: Any) -> str:
    """Firestore's type names: string, integer, float, boolean, null, timestamp, map, array, ..."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "float"
    if isinstance(value, str):
        return "string"
    if isinstance(value, datetime):
        return "timestamp"
    if isinstance(value, bytes):
        return "bytes"
    if isinstance(value, dict):
        return "map"
    if isinstance(value, list | tuple):
        return "array"
    name = type(value).__name__
    if "Reference" in name:
        return "reference"
    if name == "GeoPoint":
        return "geopoint"
    if name == "Vector":
        return "vector"
    return name


def to_json(value: Any) -> Any:
    """Firestore values as JSON; types JSON lacks are tagged so they stay recognisable."""
    kind = type_name(value)
    if kind == "timestamp":
        return {"__timestamp__": value.isoformat()}
    if kind == "bytes":
        return {"__bytes_base64__": base64.b64encode(value).decode("ascii")}
    if kind == "map":
        return {key: to_json(item) for key, item in value.items()}
    if kind in ("array", "vector"):
        return [to_json(item) for item in value]
    if kind == "reference":
        return {"__reference__": value.path}
    if kind == "geopoint":
        return {"__geopoint__": [value.latitude, value.longitude]}
    return value


def collect_fields(stats: CollectionStats, data: dict[str, Any], prefix: str = "") -> None:
    """Nested map fields as 'usage.input_tokens'; array items as 'sources[]' and 'sources[].filename'."""
    for key, value in data.items():
        name = f"{prefix}{key}"
        _count(stats, name, value)


def _count(stats: CollectionStats, name: str, value: Any) -> None:
    field_stats = stats.fields[name]
    field_stats.types[type_name(value)] += 1
    field_stats.count += 1
    if isinstance(value, dict):
        collect_fields(stats, value, prefix=f"{name}.")
    elif isinstance(value, list) and value:
        items = stats.fields[f"{name}[]"]
        items.count += 1
        for item in value:
            items.types[type_name(item)] += 1
        # Fields of map items (e.g. sources[].filename): types per item, count per document.
        keys_seen: set[str] = set()
        for item in value:
            if isinstance(item, dict):
                for key, item_value in item.items():
                    stats.fields[f"{name}[].{key}"].types[type_name(item_value)] += 1
                    keys_seen.add(key)
        for key in keys_seen:
            stats.fields[f"{name}[].{key}"].count += 1


def schema_key(collection_path: str) -> str:
    """'threads/u1__wp-c-1/turns' -> 'threads/{id}/turns': one schema per kind of collection."""
    parts = collection_path.split("/")
    return "/".join(part if index % 2 == 0 else "{id}" for index, part in enumerate(parts))


async def export_collection(collection: Any, export: Export, *, with_data: bool) -> None:
    path = collection_path(collection)
    stats = export.schema[schema_key(path)]
    # list_documents also finds documents that exist only as parents of subcollections.
    async for reference in collection.list_documents():
        snapshot = await reference.get()
        if snapshot.exists:
            data = snapshot.to_dict() or {}
            stats.document_count += 1
            collect_fields(stats, data)
            if with_data:
                export.data[path].append({"id": snapshot.id, "path": reference.path, "data": to_json(data)})
        async for subcollection in reference.collections():
            await export_collection(subcollection, export, with_data=with_data)


def collection_path(collection: Any) -> str:
    parent = getattr(collection, "parent", None)
    return f"{parent.path}/{collection.id}" if parent is not None else str(collection.id)


async def export_database(db: Any, *, only: set[str] | None, with_data: bool) -> Export:
    export = Export()
    async for collection in db.collections():
        if only is None or collection.id in only:
            await export_collection(collection, export, with_data=with_data)
    return export


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def _describe_types(types: Counter[str]) -> str:
    ordered = sorted(types.items(), key=lambda item: (-item[1], item[0]))  # most common, then by name
    if len(ordered) == 1:
        return ordered[0][0]
    return ", ".join(f"{kind} ({count})" for kind, count in ordered)


def render_schema_markdown(export: Export, project: str) -> str:
    lines = [f"# Firestore schema: {project}", "", "Worked out from the documents (Firestore has no fixed schema).", ""]
    for name in sorted(export.schema):
        stats = export.schema[name]
        lines += [f"## `{name}` ({_plural(stats.document_count, 'document')})", ""]
        if not stats.fields:
            lines += ["No saved fields: these documents exist only as parents of subcollections.", ""]
            continue
        lines += ["| Field | Type(s) | In documents |", "|---|---|---|"]
        for field_name in sorted(stats.fields):
            field_stats = stats.fields[field_name]
            lines.append(f"| `{field_name}` | {_describe_types(field_stats.types)} | {field_stats.count} |")
        lines.append("")
    return "\n".join(lines)


def schema_as_json(export: Export) -> dict[str, Any]:
    return {
        name: {
            "document_count": stats.document_count,
            "fields": {
                field_name: {"types": dict(field_stats.types), "in_documents": field_stats.count}
                for field_name, field_stats in sorted(stats.fields.items())
            },
        }
        for name, stats in sorted(export.schema.items())
    }


def write_export(export: Export, project: str, out_root: Path, *, with_data: bool) -> Path:
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    folder = out_root / f"{re.sub(r'[^A-Za-z0-9_-]', '-', project)}-{stamp}"
    folder.mkdir(parents=True)
    (folder / "schema.md").write_text(render_schema_markdown(export, project), encoding="utf-8")
    (folder / "schema.json").write_text(json.dumps(schema_as_json(export), indent=2), encoding="utf-8")
    if with_data:
        data_folder = folder / "data"
        data_folder.mkdir()
        for path, documents in sorted(export.data.items()):
            filename = path.replace("/", "__") + ".json"
            (data_folder / filename).write_text(json.dumps(documents, indent=2, ensure_ascii=False), encoding="utf-8")
    return folder


async def _main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--schema-only", action="store_true", help="write the schema without the data")
    parser.add_argument("--collections", help="comma-separated top-level collections (default: all)")
    parser.add_argument("--credentials", help="service-account key file of another Firebase project to export")
    parser.add_argument("--out", type=Path, default=EXPORT_ROOT, help=f"output folder (default {EXPORT_ROOT})")
    args = parser.parse_args()

    import firebase_admin
    from firebase_admin import credentials, firestore_async

    from app.infra.firebase import init_firebase

    if args.credentials:
        app = firebase_admin.initialize_app(credentials.Certificate(args.credentials), name="export-source")
    else:
        app = init_firebase()
    db = firestore_async.client(app)
    project = str(getattr(db, "project", "") or "firestore")
    only = {name.strip() for name in args.collections.split(",") if name.strip()} if args.collections else None
    with_data = not args.schema_only

    export = await export_database(db, only=only, with_data=with_data)
    folder = write_export(export, project, args.out, with_data=with_data)
    total = sum(stats.document_count for stats in export.schema.values())
    print(f"Exported {total} documents from {len(export.schema)} collection(s) of project '{project}' to:")
    print(f"  {folder}")
    if with_data:
        print("The data files hold users' and cases' information: keep them private.")


if __name__ == "__main__":
    asyncio.run(_main())
