"""Bulk import: load local PDFs (and .txt transcripts) into one case category.

Files go through the same path as an upload: name cleanup, PDF check, a
server-generated Storage name, a Firestore record, then embedding. Use this
instead of copying files into the bucket, which the app would not see.

    python -m scripts.import_documents --case-id wp-c-640-2025 --category "Writ Petition" ./petitions/
    python -m scripts.import_documents --case-id wp-c-640-2025 --category acts a.pdf b.pdf --apply

Without --apply it only lists what would be imported. A file whose cleaned name
already exists in that category replaces the stored one.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from dataclasses import dataclass
from pathlib import Path

from app.core.config import get_settings
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.constants import CATEGORIES
from app.domain.paths import build_case_prefix, build_document_id, sanitize_filename
from app.infra.container import Services
from app.repositories.cases import CaseRepository
from app.repositories.documents import DocumentRepository
from app.services.documents import CONTENT_TYPES, DocumentService

IMPORT_USER = User(id="bulk-import", email="")
IMPORTABLE_EXTENSIONS = tuple(CONTENT_TYPES)  # .pdf, .txt


@dataclass
class ImportResult:
    source: Path
    filename: str
    status: str  # "would_add" | "would_replace" | "imported" | "failed"
    chunk_count: int = 0
    message: str = ""


def collect_files(paths: list[Path]) -> list[Path]:
    """Files named directly, plus importable files directly inside named folders (not recursive)."""
    files: list[Path] = []
    for path in paths:
        if path.is_dir():
            files.extend(sorted(p for p in path.iterdir() if p.is_file() and p.suffix.lower() in IMPORTABLE_EXTENSIONS))
        elif path.is_file():
            files.append(path)
        else:
            raise SystemExit(f"Not found: {path}")
    return files


async def import_documents(
    services: Services, case_id: str, category: str, files: list[Path], *, should_apply: bool
) -> list[ImportResult]:
    if category not in CATEGORIES:
        raise SystemExit(f"Unknown category {category!r}. Choose one of: {', '.join(CATEGORIES)}")
    record = await CaseRepository(services.db).get(case_id)
    if record is None:
        raise SystemExit(f"No case with id {case_id!r}. The id is shown in the case's URL, e.g. wp-c-640-2025.")
    case = CaseContext(id=case_id, case_number=record["case_number"], prefix=build_case_prefix(case_id), record=record)
    documents = DocumentService(services, case, IMPORT_USER)
    repo = DocumentRepository(services.db)

    results: list[ImportResult] = []
    for source in files:
        try:
            extension = source.suffix.lower()
            filename = sanitize_filename(source.name, allowed_extensions=IMPORTABLE_EXTENSIONS)
            if not should_apply:
                is_existing = await repo.get(build_document_id(case_id, category, filename)) is not None
                results.append(ImportResult(source, filename, "would_replace" if is_existing else "would_add"))
                continue
            if extension == ".pdf" and source.stat().st_size > services.settings.upload_max_bytes:
                raise AppError(413, "payload_too_large", "File is larger than the upload limit.")
            _, chunk_count = await documents.import_document(category, filename, source.read_bytes())
            results.append(ImportResult(source, filename, "imported", chunk_count))
        except AppError as error:
            message = error.detail.get("message", "") if isinstance(error.detail, dict) else str(error.detail)
            results.append(ImportResult(source, source.name, "failed", message=str(message)))
    return results


def _print_results(results: list[ImportResult], *, should_apply: bool) -> None:
    for result in results:
        detail = f"{result.chunk_count} chunks" if result.status == "imported" else result.message
        print(f"{result.status:<14} {result.source.name} -> {result.filename}  {detail}".rstrip())
    failed_count = sum(result.status == "failed" for result in results)
    print(
        f"\n{len(results) - failed_count} file(s) {'imported' if should_apply else 'to import'}, {failed_count} failed."
    )
    if not should_apply:
        print("Dry run: nothing was written. Add --apply to import.")


async def _main(arguments: argparse.Namespace) -> int:
    from app.main import build_services  # Firebase is initialised only when actually running

    files = collect_files(arguments.paths)
    if not files:
        print("No .pdf or .txt files found.")
        return 1
    services = build_services(get_settings())
    try:
        results = await import_documents(
            services, arguments.case_id, arguments.category, files, should_apply=arguments.apply
        )
    finally:
        if services.cpu_executor is not None:
            services.cpu_executor.shutdown(wait=False, cancel_futures=True)
        services.db.close()  # type: ignore[no-untyped-call]
    _print_results(results, should_apply=arguments.apply)
    return 1 if any(result.status == "failed" for result in results) else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--case-id", required=True, help="case id from the URL, e.g. wp-c-640-2025")
    parser.add_argument("--category", required=True, help=f"one of: {', '.join(CATEGORIES)}")
    parser.add_argument("paths", nargs="+", type=Path, help="files, or folders whose .pdf/.txt files are imported")
    parser.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    sys.exit(asyncio.run(_main(parser.parse_args())))
