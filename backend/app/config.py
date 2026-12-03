"""Every constant in the backend, and nothing else (React/FastAPI standard §6, LangChain §6).

Constants only: no functions, no classes. Read them through the module
(`from app import config`, then `config.CHUNK_SIZE_DEFAULT`); tests change one with
`monkeypatch.setattr(config, "NAME", value)`.

* Values read with `os.getenv` can be set per machine in `backend/.env` (or as real
  environment variables on Cloud Run). Secrets default to "" (not set) and come only
  from the environment; the ones in REQUIRED_SETTINGS are checked at startup
  (`app/core/startup.py`).
* Everything else is changed by editing this file.

LLM models, their prices and thinking levels are data that admins edit under Master
(Firestore `models`); the values under "Model registry: starting values" only fill an
empty collection.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Names already set by the OS / shell / platform before .env is read: .env never overrides them
# (React/FastAPI §6.1 rule 8); check_config() warns when one of LOGGED_KEYS is among them.
ENV_SET_BEFORE_DOTENV: frozenset[str] = frozenset(os.environ)
DOTENV_PATH: Path = Path(__file__).resolve().parents[1] / ".env"  # backend/.env
load_dotenv(DOTENV_PATH)  # when it exists; on a server, real env vars / a secret manager

# ── App ───────────────────────────────────────────────────────────────────────
APP_NAME: str = "assistance-to-judges-api"
APP_TITLE: str = "Assistance to Judges/Lawyers API"
APP_VERSION: str = "2.0.0"
ENVIRONMENT: str = os.getenv("ENVIRONMENT", "local").strip().lower()  # local | test | staging | prod
ENVIRONMENTS: tuple[str, ...] = ("local", "test", "staging", "prod")
LOCAL_ENVIRONMENTS: tuple[str, ...] = ("local", "test")  # API docs on, no HSTS, admin fallback
LOG_LEVEL: str = os.getenv("LOG_LEVEL", "INFO").strip().upper()
API_PREFIX: str = "/api/v1"
API_DOCS_URL: str = "/api/docs"  # local and test only
OPENAPI_URL: str = "/api/openapi.json"  # local and test only; the frontend generates its types from it

# ── CORS ──────────────────────────────────────────────────────────────────────
# Comma-separated. Only for a frontend on another address (the Vite dev server locally): in production
# FastAPI serves the app on its own address, so no cross-origin calls happen. Never "*" in staging/prod.
CORS_ORIGINS: list[str] = [
    origin.strip() for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if origin.strip()
]
CORS_ALLOW_METHODS: list[str] = ["GET", "POST", "PUT", "DELETE", "OPTIONS"]
CORS_ALLOW_HEADERS: list[str] = ["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"]
CORS_EXPOSE_HEADERS: list[str] = ["X-Request-ID", "Content-Disposition"]  # request id, download filenames
AUTH_USES_COOKIES: bool = False  # Bearer tokens (Firebase ID tokens), so no CORS credentials and no CSRF

# ── Who may use the app ───────────────────────────────────────────────────────
# Comma-separated, case-insensitive. In staging/prod at least one of the two allowlists
# must be set (the app refuses to start otherwise); empty locally lets everyone in.
AUTH_ALLOWED_EMAILS: list[str] = [
    email.strip().lower() for email in os.getenv("AUTH_ALLOWED_EMAILS", "").split(",") if email.strip()
]
AUTH_ALLOWED_EMAIL_DOMAINS: list[str] = [
    domain.strip().lower().lstrip("@")
    for domain in os.getenv("AUTH_ALLOWED_EMAIL_DOMAINS", "").split(",")
    if domain.strip()
]
SHOULD_REQUIRE_VERIFIED_EMAIL: bool = os.getenv("SHOULD_REQUIRE_VERIFIED_EMAIL", "false").strip().lower() == "true"
# Admins may add and update LLM models (Master menu). Empty: every user locally, nobody in staging/prod.
AUTH_ADMIN_EMAILS: list[str] = [
    email.strip().lower() for email in os.getenv("AUTH_ADMIN_EMAILS", "").split(",") if email.strip()
]
LOG_DETAIL_MAX_CHARS: int = 300  # provider error text kept in a log line
TOKEN_CLOCK_SKEW_SECONDS: int = 30  # a PC clock a few seconds fast would otherwise reject fresh tokens

# ── Secrets (values only from .env / Secret Manager; "" = not set) ───────────
GOOGLE_API_KEY: str = os.getenv("GOOGLE_API_KEY", "")  # embeddings + Gemini models
OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")  # GPT models + Whisper transcription
GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")  # Qwen3 on Groq
COHERE_API_KEY: str = os.getenv("COHERE_API_KEY", "")  # Cohere Rerank (Rank models)
# Razorpay (Payment). Key id and secret: Dashboard -> Account & Settings -> API Keys. The webhook
# secret is the one typed when adding the webhook (Dashboard -> Webhooks), not the key secret.
RAZORPAY_KEY_ID: str = os.getenv("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET: str = os.getenv("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET: str = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")
# A service-account key as JSON text (alternative to the key file below); empty on Cloud Run.
FIREBASE_SERVICE_ACCOUNT_KEY: str = os.getenv("FIREBASE_SERVICE_ACCOUNT_KEY", "")
REQUIRED_SETTINGS: tuple[str, ...] = ("GOOGLE_API_KEY",)  # checked at startup: search cannot work without it
# Last characters logged at startup.
LOGGED_KEYS: tuple[str, ...] = (
    "GOOGLE_API_KEY",
    "OPENAI_API_KEY",
    "GROQ_API_KEY",
    "COHERE_API_KEY",
    "RAZORPAY_KEY_ID",
)
KEY_TAIL_CHARS: int = 6

# ── Firebase / GCP ────────────────────────────────────────────────────────────
# Locally: a service-account key file. On Cloud Run leave it (and the key above) empty:
# the service's own identity (Application Default Credentials) is used.
FIREBASE_SERVICE_ACCOUNT_FILE: str = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "")
FIREBASE_PROJECT_ID: str = os.getenv("FIREBASE_PROJECT_ID", "")  # empty: taken from the credentials

# ── Case files ────────────────────────────────────────────────────────────────
# Folder holding <court>/<case-id>/documents|faiss/<folder>/. Empty: the project folder
# (the parent of backend/). A relative path is resolved from where the API is started.
DOCUMENTS_ROOT: Path = Path(os.getenv("DOCUMENTS_ROOT", "").strip() or Path(__file__).resolve().parents[2])
FOLDER_LABEL_FILE: str = ".label"  # display name of a folder created in the app, kept inside it
FOLDER_NAME_MAX_CHARS: int = 40
FOLDER_LABEL_MAX_CHARS: int = 60
FILENAME_MAX_CHARS: int = 150  # names given to stored files
REQUESTED_FILENAME_MAX_CHARS: int = 300  # filenames accepted in URLs and request bodies
CASE_ID_MAX_CHARS: int = 100
CASE_ID_PATH_MAX_CHARS: int = 200
CATEGORY_MAX_CHARS: int = 50
STREAM_CHUNK_BYTES: int = 1024 * 1024  # reading files to the client
COPY_CHUNK_BYTES: int = 1024 * 1024  # moving files between folders
DOCUMENT_LIST_MAX_COUNT: int = 500  # per case + folder; these lists are small by nature

# ── Uploads and transcription ─────────────────────────────────────────────────
UPLOAD_MAX_BYTES: int = 50 * 1024 * 1024
AUDIO_MAX_BYTES: int = 25 * 1024 * 1024  # Whisper's own limit
CONTENT_TYPES: dict[str, str] = {".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8"}
PDF_MAGIC_BYTES: bytes = b"%PDF-"
NO_TEXT_MESSAGE: str = "No text could be extracted (scanned PDFs are not supported: there is no OCR)."
TRANSCRIPTION_MODEL: str = "whisper-1"
TRANSCRIPTION_TIMEOUT_SECONDS: float = 300.0
ALLOWED_AUDIO_TYPES: frozenset[str] = frozenset(
    {
        "audio/webm",
        "audio/ogg",
        "audio/wav",
        "audio/x-wav",
        "audio/wave",
        "audio/mpeg",
        "audio/mp4",
        "audio/m4a",
        "audio/x-m4a",
    }
)
AUDIO_EXTENSIONS: dict[str, str] = {  # file extension sent to Whisper per content type; others: "wav"
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
}
TRANSCRIPT_LABEL_MAX_CHARS: int = 100
TRANSCRIPT_TEXT_MAX_CHARS: int = 500_000

# ── Models: calls ─────────────────────────────────────────────────────────────
LLM_TIMEOUT_SECONDS: float = 120.0
LLM_MAX_RETRIES: int = 2  # the ONE retry layer for model calls (client-level)
LLM_REQUESTS_PER_MINUTE: int = 10  # per user, per process
CHAT_HISTORY_MAX_TOKENS: int = 12_000
CHAT_HISTORY_MAX_TURNS: int = 50
ANALYSIS_MAP_MAX_OUTPUT_TOKENS: int = 2048
ANALYSIS_MAP_CONCURRENCY: int = 4
# "Max Token" (Retrieval settings): the longest answer one call may write, for Ask AI and the
# final judgement analysis. Thinking counts against it on reasoning models, so too low a value
# can cut an answer short. Capped by the model's own output limit (its current pricing line).
MAX_OUTPUT_TOKENS_RANGE: tuple[int, int] = (1000, 20_000)
MAX_OUTPUT_TOKENS_DEFAULT: int = 2048
# Temperatures, set deliberately per step (drafting vs. note extraction).
CHAT_TEMPERATURE: float = 0.2
ANALYSIS_TEMPERATURE: float = 0.2
EXTRACTION_TEMPERATURE: float = 0.0
# Thinking level for calls no user chose one for (Analyze Judgement's part-by-part notes);
# a model without a level of this name uses its first level.
BACKGROUND_THINKING_LEVEL: str = "Low"
OUTPUT_LIMIT_REASONS: frozenset[str] = frozenset({"max_tokens", "max_output_tokens", "length"})
SSE_HEARTBEAT_SECONDS: float = 15.0
SSE_HEARTBEAT_FRAME: str = ": ping\n\n"

# ── Model registry: starting values ──────────────────────────────────────────
MODEL_PROVIDERS: tuple[str, ...] = ("google_genai", "openai", "groq", "cohere")
RERANK_ONLY_PROVIDERS: tuple[str, ...] = ("cohere",)  # hosted rerankers: no chat models
# The setting (in backend/.env) that holds each provider's key; shown when a model is unavailable.
PROVIDER_KEY_SETTINGS: dict[str, str] = {
    "google_genai": "GOOGLE_API_KEY",
    "openai": "OPENAI_API_KEY",
    "groq": "GROQ_API_KEY",
    "cohere": "COHERE_API_KEY",
}
# "rerank" is shown as "Rank": models listed under Retrieval settings -> Rank passages with.
MODEL_TYPES: tuple[str, ...] = ("chat", "embed", "rerank")
# Model Type values saved before "embed" was the name; read as their new value.
LEGACY_MODEL_TYPES: dict[str, str] = {"embedding": "embed"}
MODEL_TYPE_LABELS: dict[str, str] = {"chat": "chat", "embed": "Embed", "rerank": "Rank"}
MODEL_ID_SUFFIXES: dict[str, str] = {"embed": "embed", "rerank": "rank"}  # chat ids have none
# How a model is billed. Per search only for hosted rerankers (Cohere), which bill per search.
BILLING_TYPES: tuple[str, ...] = ("per_token", "per_search")
# Cohere counts one search per query with up to 100 documents; more count as more searches.
# A passage over 500 tokens (with the question) counts as one document per 500 tokens.
COHERE_DOCUMENTS_PER_SEARCH: int = 100
COHERE_TOKENS_PER_DOCUMENT: int = 500
SEARCH_COUNT_MAX: int = 1_000_000_000  # "Per searches" on a per-search pricing line
PRICE_USD_MAX: float = 1_000_000.0
DEFAULT_MODEL_ID: str = "gemini-2.5-flash-lite"
# Seeded into Firestore the first time the registry is read (and it is empty).
DEFAULT_MODELS: tuple[dict[str, str | bool], ...] = (
    {
        "id": "gemini-2.5-flash-lite",
        "label": "Gemini 2.5 Flash Lite",
        "provider_model_id": "google_genai:gemini-2.5-flash-lite",
        "is_reasoning_model": True,
    },
    {"id": "gpt-4.1", "label": "GPT-4.1", "provider_model_id": "openai:gpt-4.1", "is_reasoning_model": False},
    {
        "id": "qwen3-32b",
        "label": "Qwen3 32B (Groq)",
        "provider_model_id": "groq:qwen/qwen3-32b",
        "is_reasoning_model": True,
    },
    {
        "id": "cohere-rerank-3.5",
        "label": "Cohere Rerank 3.5",
        "provider_model_id": "cohere:rerank-v3.5",
        "is_reasoning_model": False,
        "model_type": "rerank",
        "billing": "per_search",
    },
    {
        "id": "gemini-2.5-flash-lite-rank",
        "label": "Gemini 2.5 Flash Lite",
        "provider_model_id": "google_genai:gemini-2.5-flash-lite",
        "is_reasoning_model": True,
        "model_type": "rerank",
    },
    {
        "id": "gemini-embedding-2-embed",
        "label": "Gemini Embedding 2",
        "provider_model_id": "google_genai:gemini-embedding-2",
        "is_reasoning_model": False,
        "model_type": "embed",
    },
)
# US$ per 1M tokens and token limits, as published when seeded; check them under Master -> Update Model.
DEFAULT_PRICING: dict[str, dict[str, float | int]] = {
    "gemini-2.5-flash-lite": {
        "input_usd_per_million_tokens": 0.10,
        "input_token_limit": 1_048_576,
        "output_usd_per_million_tokens": 0.40,
        "output_token_limit": 65_536,
    },
    "gpt-4.1": {
        "input_usd_per_million_tokens": 2.00,
        "input_token_limit": 1_047_576,
        "output_usd_per_million_tokens": 8.00,
        "output_token_limit": 32_768,
    },
    "qwen3-32b": {
        "input_usd_per_million_tokens": 0.29,
        "input_token_limit": 131_072,
        "output_usd_per_million_tokens": 0.59,
        "output_token_limit": 40_960,
    },
    "gemini-embedding-2-embed": {
        "input_usd_per_million_tokens": 0.20,
        "input_token_limit": 8_192,  # per text
        "output_usd_per_million_tokens": 0.0,
        "output_token_limit": 0,  # embeddings have no output tokens
    },
    "gemini-2.5-flash-lite-rank": {
        "input_usd_per_million_tokens": 0.10,
        "input_token_limit": 1_048_576,
        "output_usd_per_million_tokens": 0.40,
        "output_token_limit": 65_536,
    },
}
DEFAULT_PRICING_EFFECTIVE_DATE: str = "2025-01-01"
# Per-search prices (Billing = Per search): US$ per block of searches, as published when seeded.
DEFAULT_SEARCH_PRICING: dict[str, dict[str, float | int]] = {
    "cohere-rerank-3.5": {"price_usd": 2.00, "search_count": 1000},
}
# Thinking levels seeded with the default models (admins change them under Master -> Thinking Levels).
# thinking_budget is a token cap: 0 turns thinking off; Flash-Lite accepts 512-24576 (or -1: dynamic).
DEFAULT_THINKING: dict[str, dict[str, str | list[dict[str, str]]]] = {
    "gemini-2.5-flash-lite": {
        "parameter": "thinking_budget",
        "levels": [
            {"name": "Off", "value": "0"},
            {"name": "Low", "value": "1024"},
            {"name": "Medium", "value": "8192"},
            {"name": "High", "value": "24576"},
        ],
    },
    "gemini-2.5-flash-lite-rank": {
        "parameter": "thinking_budget",
        "levels": [{"name": "Off", "value": "0"}, {"name": "Low", "value": "1024"}],
    },
    "qwen3-32b": {
        "parameter": "reasoning_effort",
        "levels": [{"name": "Off", "value": "none"}, {"name": "On", "value": "default"}],
    },
}
# Parameters a thinking level may not set: they would override the app's own settings.
RESERVED_THINKING_PARAMETERS: frozenset[str] = frozenset(
    {"model", "model_provider", "api_key", "temperature", "max_tokens", "timeout", "max_retries", "streaming"}
)
MODEL_ID_MAX_CHARS: int = 64
PROVIDER_MODEL_ID_MAX_CHARS: int = 120
MODEL_LABEL_MAX_CHARS: int = 60
PRICING_LINE_MAX_COUNT: int = 20
PRICE_USD_PER_MILLION_TOKENS_MAX: float = 10_000
TOKEN_LIMIT_MAX: int = 100_000_000
THINKING_LEVEL_NAME_MAX_CHARS: int = 40
THINKING_LEVEL_VALUE_MAX_CHARS: int = 40
THINKING_PARAMETER_MAX_CHARS: int = 40
THINKING_LEVEL_MAX_COUNT: int = 12

# ── Retrieval (RAG) ───────────────────────────────────────────────────────────
# The embedding model is the enabled Embed model in the model master (Master -> Add/Update
# Model, Model Type Embed); only one may be enabled. Changing it means embedding every
# document again: documents embedded with another model show "Embed again".
EMBEDDING_DIMENSIONS: int = 3072  # vector size; Gemini embedding models default to 3072
EMBED_PROVIDERS: tuple[str, ...] = ("google_genai",)  # providers an Embed model may use
# Models that take the task as text in front of the input (task_type isn't supported);
# other Gemini embedding models get task_type retrieval_document / retrieval_query.
EMBED_INSTRUCTION_MODEL_PREFIXES: tuple[str, ...] = ("gemini-embedding-2",)
EMBED_QUERY_TEMPLATE: str = "task: question answering | query: {text}"  # a judge's question
EMBED_DOCUMENT_TEMPLATE: str = "title: {title} | text: {text}"  # title: the file name
EMBED_NO_TITLE: str = "none"  # Google's value when a passage has no title
EMBED_RETRY_ATTEMPTS: int = 4  # tries per batch when Google is busy (429) or failing (5xx)
EMBED_RETRY_FIRST_WAIT_SECONDS: float = 15.0  # doubles after each try: 15, 30, 60 s (outlasts a per-minute quota)
EMBED_BATCH_SIZE: int = 100  # texts per embedding request (Gemini's limit is 100)
INTERRUPTED_EMBEDDING_MESSAGE: str = "The server restarted while this was being embedded. Press Embed to try again."
ERROR_CHAIN_DEPTH: int = 5  # how far to follow wrapped exceptions to find the provider's error
ERROR_DETAIL_MAX_CHARS: int = 300  # provider message kept in a user-facing error
# How documents are split before embedding; chosen per user under Documents -> Chunking
# settings (remembered in their browser) and sent with each upload or Embed. Smaller chunks
# search more precisely but make more chunks to embed. The overlap must be below the size.
CHUNK_SIZE_RANGE: tuple[int, int] = (50, 6000)  # characters; 6,000 is ~1,500 English tokens
CHUNK_SIZE_DEFAULT: int = 2000
CHUNK_OVERLAP_RANGE: tuple[int, int] = (0, 2000)  # characters shared by neighbouring chunks
CHUNK_OVERLAP_DEFAULT: int = 350  # about 1/6 of the default size
RAG_MAX_CONTEXT_CHARS: int = 260_000  # ~65k tokens: room for the most chunks a user can pull
NO_CONTEXT_TEXT: str = "No supporting documents were found in the selected categories."
DUPLICATE_PROBE_CHARS: int = 200  # leading characters compared to drop duplicate passages
VECTOR_INDEX_METADATA_VERSION: int = 3
VECTOR_INDEX_CACHE_MAX_COUNT: int = 16
# Retrieval defaults and bounds for Ask AI.
# "Chunks pulled per Query" (Retrieval settings): passages sent to the model with a question.
CHUNK_COUNT_RANGE: tuple[int, int] = (4, 200)
CHUNK_COUNT_DEFAULT: int = 8
# Reranking (LangChain §5.15.4): fetch more than will be sent, rerank, keep the best.
RERANK_FETCH_MULTIPLIER: int = 3  # candidates fetched per passage kept...
RERANK_FETCH_MIN_COUNT: int = 20  # ...but at least this many
RERANK_FETCH_MAX_COUNT: int = 300  # ...and at most this many (cost: you pay per passage or token)
RERANK_PASSAGE_CHARS: int = 6_000  # passage length sent to a reranker: the largest chunk, whole
RERANK_TIMEOUT_SECONDS: float = 30.0  # Cohere
RERANK_LLM_BATCH_SIZE: int = 25  # passages graded per LLM call (shorter replies are more reliable)
RERANK_LLM_CONCURRENCY: int = 4
RERANK_LLM_MAX_OUTPUT_TOKENS: int = 1024
RERANK_TEMPERATURE: float = 0.0
RERANK_THINKING_LEVEL: str = "Off"  # ranking gains little from thinking; else the model's first level
QUESTION_MAX_CHARS: int = 8000
QUESTION_CATEGORY_MAX_COUNT: int = 20

# ── Judgement analysis ────────────────────────────────────────────────────────
# Context searched when critiquing a judgement (excludes the judgement itself).
ANALYSIS_CONTEXT_CATEGORIES: tuple[str, ...] = (
    "court-proceedings",
    "writ-petition",
    "affidavit",
    "constitution",
    "acts",
    "previous-judgements",
)
# Map-reduce sizing for long judgements.
JUDGEMENT_MAP_EXCERPT_CHARS: int = 40_000  # ~10k tokens per excerpt
JUDGEMENT_MAP_EXCERPT_OVERLAP_CHARS: int = 1_000
JUDGEMENT_MAP_MAX_EXCERPTS: int = 25
JUDGEMENT_MAX_CHARS: int = 1_000_000
ANALYSIS_SEARCH_SEED_CHARS: int = 3_000
ANALYSIS_PASSAGE_COUNT: int = 24  # related passages sent with the judgement

# ── Cases and folders ─────────────────────────────────────────────────────────
# Folders every case has, in the order the Documents page shows them. A folder name is
# also the category id used by the API and the search indexes. Users can add their own
# folders; those follow these, sorted by name.
BUILT_IN_FOLDERS: tuple[str, ...] = (
    "orders",
    "previous-judgements",
    "acts",
    "affidavit",
    "writ-petition",
    "court-proceedings",
    "constitution",
    "judgement",
)
FOLDER_LABELS: dict[str, str] = {
    "orders": "Orders",
    "previous-judgements": "Previous Judgements",
    "acts": "Acts",
    "affidavit": "Affidavit",
    "writ-petition": "Writ Petition",
    "court-proceedings": "Court Proceedings",
    "constitution": "Constitution",
    "judgement": "Judgement",
}
COURT_PROCEEDINGS_CATEGORY: str = "court-proceedings"
JUDGEMENT_CATEGORY: str = "judgement"
# Court dropdown; each court's folder is its kebab-case form ('Supreme Court' -> supreme-court).
COURT_OPTIONS: tuple[str, ...] = ("Supreme Court", "High Court", "District Court")
SHORT_CASE_NAME_MAX_CHARS: int = 15
CASE_NUMBER_MAX_CHARS: int = 120
CASE_NAME_MAX_CHARS: int = 500
CASE_PARTY_TEXT_MAX_CHARS: int = 5000  # petitioners and respondents
# Lawyers: picked per case from Master -> Lawyers; each case row can be marked inactive
# (no longer appearing for that side; kept for the record, not sent to the assistant).
LAWYER_NAME_MAX_CHARS: int = 200
LAWYER_ID_MAX_CHARS: int = 120
CASE_LAWYERS_MAX_COUNT: int = 100  # per side
# Cases saved before lawyers were rows held one text box per side; it is split on these.
LEGACY_LAWYER_SEPARATORS: str = r"[\n;,]+"
LAWYER_INACTIVE_NOTE: str = "no longer appearing"  # how inactive lawyers are shown to the assistant
# Master -> Advocates (the lawyers list): contact details. Only the name is required.
ADVOCATE_AOR_CODE_MAX_CHARS: int = 20  # Advocate-on-Record code
ADVOCATE_EMAIL_MAX_CHARS: int = 254
ADVOCATE_ADDRESS_MAX_CHARS: int = 500
ADVOCATE_MOBILE_PATTERN: str = r"^(\+91[ -]?)?[6-9]\d{9}$"  # an Indian mobile number
ADVOCATE_EMAIL_PATTERN: str = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
PIN_CODE_PATTERN: str = r"^[1-9]\d{5}$"  # Indian PIN code
# Master -> States: offered in an advocate's State dropdown; seeded with these once.
STATE_NAME_MAX_CHARS: int = 100
DEFAULT_STATES: tuple[str, ...] = (
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chhattisgarh",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
    # Union territories
    "Andaman and Nicobar Islands",
    "Chandigarh",
    "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi",
    "Jammu and Kashmir",
    "Ladakh",
    "Lakshadweep",
    "Puducherry",
)
CASE_DESCRIPTION_MAX_CHARS: int = 20_000
KEY_ISSUE_MAX_COUNT: int = 100
KEY_ISSUE_MAX_CHARS: int = 1000
CASE_SEARCH_FIELDS: tuple[str, ...] = (
    "case_number",
    "court",
    "case_name",
    "petitioners",
    "respondents",
    "petitioner_lawyers",
    "respondent_lawyers",
)
# Recognised court-proceeding reporters, used to locate the proceeding date.
PROCEEDING_AUTHORS: tuple[str, ...] = (
    "Namrata Banerjee",
    "Advay Vora",
    "R. Sai Spandana",
    "Shashank Rai",
)

# ── Charges on balance top-ups (Master -> Charges) ─────────────────────────────
# Added to every top-up at the row in effect on the day of payment; the total is charged in
# rupees at that row's rate. Rows whose date has come are locked (they priced real payments).
CHARGES_TIMEZONE: str = "Asia/Kolkata"  # decides "today", i.e. which row is in effect
DEFAULT_CHARGES: tuple[dict[str, float | str], ...] = (  # seeded the first time Charges is read
    {"service_charge_percent": 10.0, "gst_percent": 18.0, "usd_to_inr_rate": 88.0, "effective_date": "2000-01-01"},
)
CHARGES_EXAMPLE_TOP_UP_USD: str = "5.00"  # the worked example on the Charges page
MONEY_ROUNDING_STEP: str = "0.01"  # amounts are rounded to the cent / paisa at each step
CHARGE_PERCENT_MAX: float = 100.0
USD_TO_INR_RATE_MAX: float = 1000.0
CHARGES_ROW_MAX_COUNT: int = 50

# ── Payment: one US$ balance per user, topped up through Razorpay ─────────────
TOP_UP_USD_RANGE: tuple[float, float] = (1.0, 1000.0)
TOP_UP_USD_DEFAULT: float = 5.0
MICRO_USD_PER_USD: int = 1_000_000  # balances and costs are stored as whole micro-dollars
BALANCE_FLOOR_USD: float = 0.0  # AI calls are refused at or below this balance (402 insufficient_balance)
RAZORPAY_API_URL: str = "https://api.razorpay.com/v1"
RAZORPAY_TIMEOUT_SECONDS: float = 15.0
RAZORPAY_CURRENCY: str = "INR"
PAISE_PER_RUPEE: int = 100
RAZORPAY_PAID_EVENTS: tuple[str, ...] = ("order.paid", "payment.captured")  # webhooks that credit
RAZORPAY_FAILED_EVENTS: tuple[str, ...] = ("payment.failed",)
RAZORPAY_ID_MAX_CHARS: int = 64
RAZORPAY_SIGNATURE_MAX_CHARS: int = 128
PAYMENT_PAGE_SIZE_DEFAULT: int = 20
PAYMENT_PAGE_SIZE_MAX: int = 50

# ── Users ─────────────────────────────────────────────────────────────────────
FULL_NAME_MAX_CHARS: int = 200

# ── Lists, ids and paging ─────────────────────────────────────────────────────
PAGE_SIZE_DEFAULT: int = 20
PAGE_SIZE_MAX: int = 50
CASE_PAGE_SIZE_DEFAULT: int = 50
CASE_PAGE_SIZE_MAX: int = 100
CASE_SEARCH_QUERY_MAX_CHARS: int = 200
USAGE_PAGE_SIZE_DEFAULT: int = 50
USAGE_PAGE_SIZE_MAX: int = 200
CURSOR_MAX_CHARS: int = 200
CASE_CURSOR_MAX_CHARS: int = 400
RESOURCE_ID_PATTERN: str = r"^[A-Za-z0-9_-]+$"  # jobs, turns, analyses
RESOURCE_ID_MIN_CHARS: int = 8
RESOURCE_ID_MAX_CHARS: int = 64
IDEMPOTENCY_KEY_PATTERN: str = r"^[A-Za-z0-9._:-]{8,100}$"
IDEMPOTENCY_KEY_MAX_CHARS: int = 100
FIRESTORE_DELETE_BATCH_SIZE: int = 400  # below Firestore's 500 writes per batch

# ── Jobs ──────────────────────────────────────────────────────────────────────
JOB_MAX_RUNTIME_SECONDS: int = 1800
JOB_STALE_AFTER_SECONDS: int = 300
JOB_ACTIVE_STATUSES: tuple[str, ...] = ("queued", "running")
JOB_LIST_MAX_COUNT: int = 200  # a user's jobs read for one case
CPU_WORKER_COUNT: int = 2  # processes for PDF parsing and FAISS work; 0 = threads (tests)

# ── Frontend (the built React app, served by this API on the same address) ─────
# Empty: frontend/dist in the project folder. When it has no index.html the API serves only /api.
FRONTEND_DIST_DIR: Path = Path(
    os.getenv("FRONTEND_DIST_DIR", "").strip() or Path(__file__).resolve().parents[2] / "frontend" / "dist"
)
FRONTEND_ASSETS_PATH: str = "/assets"  # Vite's hashed files: cached for a year
ASSETS_CACHE_CONTROL: str = "public, max-age=31536000, immutable"
INDEX_CACHE_CONTROL: str = "no-cache"  # index.html: always check for a new build

# ── Security headers ──────────────────────────────────────────────────────────
HSTS_HEADER_VALUE: str = "max-age=31536000; includeSubDomains"
# The SPA: own scripts and styles only (no inline), API on the same origin, Firebase Auth endpoints,
# and Razorpay Checkout (its script, its payment window in a frame, and its calls).
FRONTEND_CSP: str = (
    "default-src 'self'; script-src 'self' https://*.razorpay.com; style-src 'self'; "
    "img-src 'self' data: https://*.razorpay.com; media-src 'self' blob:; font-src 'self'; "
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com "
    "https://*.razorpay.com; frame-src https://*.razorpay.com; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)
API_CSP: str = "default-src 'none'; frame-ancestors 'none'"  # JSON, SSE and downloads: nothing may run
PERMISSIONS_POLICY: str = "microphone=(self), camera=(), geolocation=()"  # microphone: Court Proceedings

# ── Error envelope: default code per HTTP status ─────────────────────────────
ERROR_CODES: dict[int, str] = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "payload_too_large",
    415: "unsupported_media_type",
    422: "validation_error",
    429: "rate_limited",
    502: "upstream_error",
    503: "unavailable",
}

# ── Firestore collections: plural snake_case nouns ────────────────────────────
COLLECTION_CASES: str = "cases"
COLLECTION_DOCUMENTS: str = "documents"
COLLECTION_USERS: str = "users"
COLLECTION_ANALYSES: str = "analyses"
COLLECTION_MODELS: str = "models"
COLLECTION_THREADS: str = "threads"
COLLECTION_THREAD_TURNS: str = "turns"
COLLECTION_JOBS: str = "jobs"
COLLECTION_USAGE_SUMMARIES: str = "usage_summaries"
COLLECTION_USAGE_CALLS: str = "calls"
COLLECTION_APP_SETTINGS: str = "app_settings"  # one document per admin setting
COLLECTION_BALANCES: str = "balances"  # one per user: balance_micro_usd
COLLECTION_PAYMENTS: str = "payments"  # under balances/{user_id}: top-ups
COLLECTION_PAYMENT_CREDITS: str = "payment_credits"  # under balances/{user_id}: one per credited payment
COLLECTION_RAZORPAY_ORDERS: str = "razorpay_orders"  # order id -> user and payment (for webhooks)
COLLECTION_RAZORPAY_EVENTS: str = "razorpay_events"  # webhook event ids already handled
COLLECTION_LAWYERS: str = "lawyers"  # Master -> Advocates: names to pick from on a case
COLLECTION_STATES: str = "states"  # Master -> States: an advocate's State dropdown
CHARGES_DOCUMENT_ID: str = "charges"
