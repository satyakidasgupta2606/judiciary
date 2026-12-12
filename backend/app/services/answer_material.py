"""The material that goes with a question to the AI, by the retrieval settings: the whole
documents (Automatic, when small), a search of every chunk, or a search of the saved summaries;
with an optional re-ranker. Shared by Ask AI and the Court Room's AI. Charges the query's
embedding and the re-ranking to `billing`."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.infra.container import Services
from app.rag.rerank import Reranker
from app.rag.retrieval import Retrieval, retrieve_passages
from app.schemas.chat import RetrievalSettingsCreate
from app.services.billing import BillingService
from app.services.material import MaterialService, choose_material, describe_missing


@dataclass
class AnswerMaterial:
    result: Retrieval
    used: dict[str, Any]  # what was done, as recorded with the answer (TurnRead.retrieval)
    sent: str  # all, search or summaries


async def check_summaries(
    services: Services, case: CaseContext, user: User, categories: list[str], settings: RetrievalSettingsCreate
) -> None:
    """422 when the settings search the saved summaries and there are none."""
    if settings.material_mode != "summaries":
        return
    if not (await MaterialService(services, case, user).find_summaries(categories)).document_ids:
        raise AppError(
            422,
            "no_summaries",
            "None of the documents in the chosen folders has a saved summary. Summarize a document "
            "and click Save, or choose another option under Material sent with each question.",
        )


async def gather_answer_material(
    services: Services,
    case: CaseContext,
    user: User,
    billing: BillingService,
    question: str,
    categories: list[str],
    settings: RetrievalSettingsCreate,
    reranker: Reranker | None,
) -> AnswerMaterial:
    categories = list(dict.fromkeys(categories))
    material = MaterialService(services, case, user)
    summary = await material.summarize(categories)
    sent = choose_material(settings.material_mode, summary)
    used: dict[str, Any] = {
        "material_mode": settings.material_mode,
        "material_sent": sent,
        "material_chars": summary.total_chars,
    }
    if sent == "all":  # no search, no embedding or reranking charge
        whole = await material.gather(categories)
        used["sent_chars"] = whole.sent_chars
        return AnswerMaterial(Retrieval(hits=whole.hits, warnings=whole.warnings), used, sent)
    summary_ids: set[str] | None = None
    missing_warning: str | None = None
    if sent == "summaries":
        saved = await material.find_summaries(categories)
        summary_ids = saved.document_ids
        used["summary_count"] = len(saved.document_ids)
        missing_warning = describe_missing(saved.missing) if saved.missing else None
    result = await retrieve_passages(
        services.vector_store,
        case.prefix,
        categories,
        question,
        passage_count=settings.chunk_count,
        reranker=reranker,
        search_type=settings.search_type,
        mmr_variety=settings.mmr_variety,
        document_ids=summary_ids,
    )
    if missing_warning:
        result.warnings.insert(0, missing_warning)
    if settings.material_mode == "documents":  # only Ask AI reads whole documents (group by group)
        result.warnings.insert(0, config.DOCUMENTS_NOT_IN_COURT_MESSAGE)
    if result.settings:
        used.update(
            result.settings.to_record(),
            rerank_model_id=reranker.model_id if reranker else None,
            rerank_model_label=reranker.label if reranker else None,
        )
    if result.embedded_query:
        await billing.charge_embedding(
            [result.embedded_query], kind="query_embedding", duration_seconds=result.search_seconds
        )
    if reranker is not None:
        await billing.charge(
            model_id=reranker.model_id,
            model_label=reranker.label,
            kind="rerank",
            usage=result.rerank_usage,
            search_count=result.rerank_search_count,
            duration_seconds=result.rerank_seconds,
        )
    return AnswerMaterial(result, used, sent)
