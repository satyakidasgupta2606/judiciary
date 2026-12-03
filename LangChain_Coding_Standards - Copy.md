# LangChain Coding Standards & Best Practices Guide

**Version:** 1.2  
**Last Updated:** November 2026  
**Primary Focus:** Python (LangChain + LangGraph)  

This document provides a comprehensive set of coding standards, architectural guidelines, and production best practices for building applications with LangChain and LangGraph. It draws from official LangChain contribution guidelines, LCEL patterns, production patterns, and community best practices.

**Minimum versions (features used in this guide):**
- `langchain>=1.3.14` — required for `ToolErrorMiddleware` and current agent middleware
- `langgraph>=1.2` — required for node `timeout` / `error_handler` APIs

---

## Contents

- [1. Core Philosophy](#1-core-philosophy)
  - [1.1 Best Practices Checklist (quick map)](#11-best-practices-checklist-quick-map)
- [2. Project Structure](#2-project-structure)
- [3. Code Style & Quality Standards](#3-code-style--quality-standards)
  - [3.1 General Python Style](#31-general-python-style)
  - [3.2 Naming Conventions](#32-naming-conventions)
  - [3.3 Docstrings](#33-docstrings)
  - [3.4 Function Length & Complexity](#34-function-length--complexity)
- [4. LangChain-Specific Coding Standards](#4-langchain-specific-coding-standards)
  - [4.1 Always Prefer LCEL](#41-always-prefer-lcel)
  - [4.2 Name Runnable Steps for Observability](#42-name-runnable-steps-for-observability)
  - [4.3 Structured Outputs](#43-structured-outputs)
  - [4.4 Common LCEL Patterns](#44-common-lcel-patterns)
  - [4.5 Error Handling & Resilience](#45-error-handling--resilience)
  - [4.6 Temperature Guidelines](#46-temperature-guidelines)
  - [4.7 Message Standards](#47-message-standards)
  - [4.8 Prompt Templates (ChatPromptTemplate)](#48-prompt-templates-chatprompttemplate)
- [5. Agents & LangGraph Standards](#5-agents--langgraph-standards)
  - [5.0 Tools Standards](#50-tools-standards)
  - [5.1 Recommended: Create an Agent with create_agent](#51-recommended-create-an-agent-with-create_agent)
  - [5.2 Custom Agent with StateGraph (More Control)](#52-custom-agent-with-stategraph-more-control)
  - [5.3 Anti-Pattern (Avoid)](#53-anti-pattern-avoid)
  - [5.4 Agent Orchestration Framework](#54-agent-orchestration-framework)
  - [5.5 Multi-Agent Systems](#55-multi-agent-systems)
  - [5.6 Human-in-the-Loop (HITL)](#56-human-in-the-loop-hitl)
  - [5.7 Streaming Agent Responses](#57-streaming-agent-responses)
  - [5.8 Memory & Checkpointing](#58-memory--checkpointing)
  - [5.9 Context Engineering](#59-context-engineering)
  - [5.10 Guardrails](#510-guardrails)
  - [5.11 RAG Standards](#511-rag-standards)
  - [5.12 LangGraph Production API Standards](#512-langgraph-production-api-standards)
  - [5.13 Error Handling Strategies](#513-error-handling-strategies)
  - [5.14 Circuit Breakers & Resilience4j Patterns](#514-circuit-breakers--resilience4j-patterns)
- [6. Configuration & Secrets](#6-configuration--secrets)
- [7. Testing Standards](#7-testing-standards)
  - [7.1 Evaluation Standards](#71-evaluation-standards)
- [8. Observability & Monitoring (LangSmith Standards)](#8-observability--monitoring-langsmith-standards)
  - [8.1 Enable tracing](#81-enable-tracing)
  - [8.2 Projects, environments, and naming](#82-projects-environments-and-naming)
  - [8.3 Metadata and tags conventions](#83-metadata-and-tags-conventions)
  - [8.4 Trace non-LangChain code with @traceable](#84-trace-non-langchain-code-with-traceable)
  - [8.5 Privacy: mask inputs/outputs and sample](#85-privacy-mask-inputsoutputs-and-sample)
  - [8.6 Feedback API (thumbs, scores)](#86-feedback-api-thumbs-scores)
  - [8.7 Annotation queues, online evaluators, automation rules](#87-annotation-queues-online-evaluators-automation-rules)
  - [8.8 Evaluations in CI (pytest / Vitest) and experiment comparison](#88-evaluations-in-ci-pytest--vitest-and-experiment-comparison)
  - [8.9 Prompt management (Prompt Hub)](#89-prompt-management-prompt-hub)
  - [8.10 Studio, dashboards, and alerts](#810-studio-dashboards-and-alerts)
  - [8.11 OpenTelemetry and API keys](#811-opentelemetry-and-api-keys)
  - [8.12 Observability checklist](#812-observability-checklist)
- [9. Cost & Performance Optimization](#9-cost--performance-optimization)
  - [9.1 LLM cache setup](#91-llm-cache-setup)
  - [9.2 Rate limiting](#92-rate-limiting)
  - [9.3 Async rules](#93-async-rules)
  - [9.4 Structured output strategies](#94-structured-output-strategies)
  - [9.5 Message trimming / summarization](#95-message-trimming--summarization)
  - [9.6 Provider prompt caching](#96-provider-prompt-caching)
  - [9.7 Reasoning / "thinking" models](#97-reasoning--thinking-models)
  - [9.8 Output caps (max_tokens) and cut-off responses](#98-output-caps-max_tokens-and-cut-off-responses)
  - [9.9 Measuring usage per run and per user](#99-measuring-usage-per-run-and-per-user)
  - [9.10 Batch APIs for offline work](#910-batch-apis-for-offline-work)
  - [9.11 Token cost review (quick map)](#911-token-cost-review-quick-map)
  - [9.12 Token cost of tools](#912-token-cost-of-tools)
- [10. Security Guidelines](#10-security-guidelines)
- [11. Full-Stack Standard: React + FastAPI + Firebase](#11-full-stack-standard-react--fastapi--firebase)
  - [11.1 High-Level Architecture](#111-high-level-architecture)
  - [11.2 Recommended Monorepo / Project Structure](#112-recommended-monorepo--project-structure)
  - [11.3 Backend (FastAPI) Standards](#113-backend-fastapi-standards)
  - [11.4 Firestore Data Model](#114-firestore-data-model)
  - [11.5 Frontend (React + TypeScript) Standards](#115-frontend-react--typescript-standards)
  - [11.6 Security Rules (Firestore)](#116-security-rules-firestore)
  - [11.7 End-to-End Standards Summary](#117-end-to-end-standards-summary)
  - [11.8 Deployment: Cloud Run + Firebase Hosting](#118-deployment-cloud-run--firebase-hosting)
- [12. Agents in Production](#12-agents-in-production)
  - [12.1 Production Readiness Principles](#121-production-readiness-principles)
  - [12.2 Reliability Patterns](#122-reliability-patterns)
  - [12.3 Safety & Guardrails](#123-safety--guardrails)
  - [12.4 Observability (Required in Production)](#124-observability-required-in-production)
  - [12.5 Cost Control](#125-cost-control)
  - [12.6 Scaling & Performance](#126-scaling--performance)
  - [12.7 Versioning & Rollout](#127-versioning--rollout)
  - [12.8 Online Evaluation & Feedback Loop](#128-online-evaluation--feedback-loop)
  - [12.9 Production Agent Checklist](#129-production-agent-checklist)
  - [12.10 Anti-Patterns in Production](#1210-anti-patterns-in-production)
- [13. Documentation & Maintainability](#13-documentation--maintainability)
- [14. Common Anti-Patterns to Avoid](#14-common-anti-patterns-to-avoid)
- [15. Checklist Before Merging / Shipping](#15-checklist-before-merging--shipping)
- [16. Quick Reference: Preferred Imports (Modern)](#16-quick-reference-preferred-imports-modern)
- [17. Remediation Reference — Corrected Code Snippets](#17-remediation-reference--corrected-code-snippets)
  - [17.1 Agent factory: create_agent (not create_react_agent)](#171-agent-factory-create_agent-not-create_react_agent)
  - [17.2 Safe calculator tool (no eval)](#172-safe-calculator-tool-no-eval)
  - [17.3 Supervisor routing with structured output + step limit](#173-supervisor-routing-with-structured-output--step-limit)
  - [17.4 HITL: resume must execute tools (not jump to END)](#174-hitl-resume-must-execute-tools-not-jump-to-end)
  - [17.5 Tracing env vars (LANGSMITH_*)](#175-tracing-env-vars-langsmith_)
  - [17.6 Evaluation with openevals (not LangChainStringEvaluator)](#176-evaluation-with-openevals-not-langchainstringevaluator)
  - [17.7 Settings: pydantic-settings v2 model_config](#177-settings-pydantic-settings-v2-model_config)
  - [17.8 Dockerfile: respect Cloud Run $PORT](#178-dockerfile-respect-cloud-run-port)
  - [17.9 Rate limiting: shared store for multi-instance](#179-rate-limiting-shared-store-for-multi-instance)
  - [17.10 Cost tracking: prefer LangSmith over OpenAI-only callbacks](#1710-cost-tracking-prefer-langsmith-over-openai-only-callbacks)
  - [17.11 Product naming: LangSmith Deployment](#1711-product-naming-langsmith-deployment)
  - [17.12 Multi-provider models with init_chat_model](#1712-multi-provider-models-with-init_chat_model)
  - [17.13 Minimal RAG retrieval pattern](#1713-minimal-rag-retrieval-pattern)
  - [17.14 Legacy chains: do not use langchain-classic for new work](#1714-legacy-chains-do-not-use-langchain-classic-for-new-work)

---

## 1. Core Philosophy

1. **Prefer LCEL over legacy chains** — Always use LangChain Expression Language (`|` operator) for new code. Legacy classes (`LLMChain`, `SequentialChain`, `ConversationChain`, etc.) live only in the short-lived `langchain-classic` package (security fixes until ~Dec 2026). **Do not use them in new code; migrate existing usage off `langchain-classic`.**
2. **Use LangGraph for complex workflows** — Linear pipelines → LCEL. Agents, cycles, branching, human-in-the-loop, durable state → LangGraph.
3. **Composable & Observable** — Design every component as a `Runnable`. Enable tracing (LangSmith) from day one.
4. **Type safety & Explicitness** — Full type hints, structured outputs, and clear interfaces.
5. **Production-first mindset** — Fallbacks, retries, timeouts, cost controls, and evaluation are not optional.
6. **Security by default** — Never hardcode secrets. Minimize tool permissions. Validate all external inputs.

### 1.1 Best Practices Checklist (quick map)

Use this as a pre-ship / design review list. Each item links to the detailed standard in this guide.

| # | Practice | Where in this guide |
|---|----------|---------------------|
| 1 | Prefer **LCEL**; no new legacy chains (`LLMChain`, etc.) | §1, §4.1, §17.14 |
| 2 | Agents via **`create_agent`** (not deprecated `create_react_agent`); **default to no tools** — `tools=[]` or plain LCEL unless tool choice is dynamic | §5.1, §9.12, §17.1 |
| 3 | **Tools**: `@tool`, clear name/description, Pydantic `args_schema` when needed | §5.0 |
| 4 | **Messages**: System / Human / AI / Tool + content blocks; pair every tool call with a ToolMessage | §4.7 |
| 5 | **Middleware**: retries, tool errors, call limits, HITL, PII as needed | §5.10, §12.2 |
| 6 | **Checkpointer** for multi-turn; durable Postgres in prod; always pass `thread_id` | §5.8, §5.12 |
| 7 | **Store** for cross-thread long-term memory; namespace by user/tenant | §5.8 (LangGraph Store) |
| 8 | **Context engineering**: right tools, prompts, and retrieved facts—not full history every turn | §5.9 |
| 9 | **HITL** for irreversible actions; resume must run tools and emit ToolMessages on reject | §5.6, §17.4 |
| 10 | **Streaming** for user-facing apps (tokens + progress modes) | §5.7 |
| 11 | **RAG**: load → split → embed → retrieve → (rerank) → cite sources | §5.11 |
| 12 | **Guardrails**: input/output validation, layered middleware | §5.10 |
| 13 | **Error handling**: RetryPolicy / TimeoutPolicy on nodes; error ToolMessages for recoverable tool failures | §5.13 |
| 14 | **Circuit breakers** on providers; map open circuit to HTTP 503 | §5.14 |
| 15 | **Config & secrets**: pydantic-settings, no hardcoded keys | §6 |
| 16 | **Tests + evals**: unit/integration; openevals + LangSmith experiments | §7, §7.1, §17.6 |
| 17 | **LangSmith**: tracing, tags/metadata, sampling/masking, feedback, CI evals | §8 |
| 18 | **Cost**: cache-friendly prompt order, reasoning settings, `max_tokens`, one retry layer, capped tool results, per-user token budgets, Batch APIs offline | §9, §12.5 |
| 19 | **Security**: least-privilege tools, validate I/O, no PII in traces/logs without policy | §10 |
| 20 | **Production agents**: reliability, observability, versioning, online feedback | §12 |
| 21 | **Full-stack**: FastAPI streaming + React + Firebase; Cloud Run `$PORT` | §11 |
| 22 | **Async**: no blocking calls inside async nodes; use async checkpointers/stores | §9.3, §5.12 |

**Minimum versions:** `langchain>=1.3.14`, `langgraph>=1.2` (see header).

**Before merge:** also complete §15 (Checklist Before Merging / Shipping) and §12.9 (Production Agent Checklist).

---

## 2. Project Structure

### Recommended Directory Layout (Python)

```text
my-langchain-app/
├── .env                          # Secrets (never commit)
├── .gitignore
├── pyproject.toml                 # or requirements.txt + poetry/uv
├── README.md
├── src/
│   └── app/
│       ├── __init__.py
│       ├── config.py              # Settings, model configs, env loading
│       ├── models.py              # Model initialization & factories
│       ├── prompts/
│       │   ├── __init__.py
│       │   └── templates.py       # All prompt templates
│       ├── chains/
│       │   ├── __init__.py
│       │   ├── rag.py
│       │   └── analysis.py
│       ├── tools/
│       │   ├── __init__.py
│       │   ├── search.py
│       │   └── database.py
│       ├── agents/                # or graphs/ for LangGraph
│       │   ├── __init__.py
│       │   └── research_agent.py
│       ├── memory/                # Optional
│       └── utils/
│           └── helpers.py
├── data/
│   └── documents/                 # Source documents for RAG
├── tests/
│   ├── unit/
│   ├── integration/
│   └── eval/
│       ├── datasets/
│       └── evaluators.py
└── scripts/
    ├── ingest.py
    └── evaluate.py
```

### Key Principles

- Keep prompts, chains, tools, and agents in separate modules.
- Configuration lives in one place (`config.py`).
- Use `src/` layout for clean imports and packaging.
- For LangGraph deployments, include a `langgraph.json` at the appropriate level.

---

## 3. Code Style & Quality Standards

### 3.1 General Python Style

- Follow **PEP 8** with these practical adjustments:
  - Line length: 88–100 characters (Black/Ruff default is fine).
  - Use `ruff` for linting + formatting (preferred over separate Black + isort + flake8).
- **Type hints are mandatory** for all public functions and methods.
- Use modern Python typing (`list[str]`, `str | None`, `dict[str, Any]`).
- Prefer absolute imports. Ban relative imports in production packages where possible.

### 3.2 Naming Conventions

| Item              | Convention          | Example                     |
|-------------------|---------------------|-----------------------------|
| Functions/vars    | `snake_case`        | `format_docs`, `user_query` |
| Classes           | `PascalCase`        | `ResearchAgent`, `RagChain` |
| Constants         | `UPPER_SNAKE_CASE`  | `MAX_RETRIES`, `DEFAULT_MODEL` |
| Modules/files     | `snake_case`        | `rag_chain.py`              |
| Private members   | `_leading_underscore` | `_internal_helper`        |

### 3.3 Docstrings

Use **Google-style** docstrings for all public APIs:

```python
def process_documents(
    docs: list[Document],
    processor: DocumentProcessor,
    *,
    batch_size: int = 100,
) -> ProcessingResult:
    """Process documents in batches.

    Args:
        docs: List of documents to process.
        processor: Document processing instance.
        batch_size: Number of documents per batch.

    Returns:
        Processing results with success/failure counts.

    Raises:
        ValueError: If docs is empty.
    """
```

- One-line summary first.
- Document parameters, returns, and raised exceptions.
- Focus on *why* and contracts, not implementation details.

### 3.4 Function Length & Complexity

- Aim for functions < 20–30 lines.
- Break complex logic into smaller, named `RunnableLambda`s or helper functions.
- Prefer composition over deep nesting.

---

## 4. LangChain-Specific Coding Standards

### 4.1 Always Prefer LCEL

```python
# ✅ DO
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_openai import ChatOpenAI

prompt = ChatPromptTemplate.from_template("Tell me a joke about {topic}")
model = ChatOpenAI(model="gpt-4o-mini", temperature=0.7)
parser = StrOutputParser()

chain = prompt | model | parser
result = chain.invoke({"topic": "programming"})
```

```python
# ❌ DON'T (deprecated — and the import path below no longer exists in langchain v1)
# from langchain.chains import LLMChain  # ModuleNotFoundError on modern installs
from langchain_classic.chains import LLMChain  # only if you must touch legacy code
chain = LLMChain(llm=model, prompt=prompt)
# Prefer: prompt | model | parser  (LCEL). Migrate off langchain-classic entirely.
```

### 4.2 Name Runnable Steps for Observability

```python
chain = (
    prompt.with_config(run_name="format_prompt")
    | model.with_config(run_name="generate")
    | parser.with_config(run_name="parse_output")
)
```

This makes LangSmith traces much more readable.

### 4.3 Structured Outputs

Prefer `with_structured_output` over manual parsing whenever possible:

```python
from pydantic import BaseModel, Field

class Joke(BaseModel):
    setup: str = Field(description="The setup of the joke")
    punchline: str = Field(description="The punchline")

structured_llm = model.with_structured_output(Joke)
```

### 4.4 Common LCEL Patterns

**Adding context (RAG-style):**

```python
from langchain_core.runnables import RunnablePassthrough

chain = (
    RunnablePassthrough.assign(
        context=retriever | format_docs
    )
    | prompt
    | model
    | parser
)
```

**Parallel execution:**

```python
from langchain_core.runnables import RunnableParallel

chain = RunnableParallel(
    summary=summary_chain,
    keywords=keyword_chain,
) | combine_results
```

**Routing / Branching:**

```python
from langchain_core.runnables import RunnableBranch

branch = RunnableBranch(
    (lambda x: x["topic"] == "math", math_chain),
    (lambda x: x["topic"] == "history", history_chain),
    general_chain,  # default
)
```

### 4.5 Error Handling & Resilience

```python
# Fallbacks
safe_chain = primary_chain.with_fallbacks([fallback_chain])

# Retries
resilient_chain = chain.with_retry(
    stop_after_attempt=3,
    wait_exponential_jitter=True,
)

# Timeouts + retries on model (+ output cap)
model = ChatOpenAI(
    model="gpt-4o",
    timeout=30,
    max_retries=2,
    max_tokens=2048,
)
```

Always handle failures gracefully in user-facing code. Pick **one** of these retry layers per call path — `chain.with_retry(...)` around a model that already has `max_retries=2` multiplies attempts (§5.13).

### 4.6 Temperature Guidelines

| Task Type                    | Recommended Temperature |
|-----------------------------|-------------------------|
| Classification / Extraction | `0.0`                   |
| Structured output           | `0.0` – `0.1`           |
| Creative generation         | `0.7` – `1.0`           |
| Balanced / general          | `0.3` – `0.7`           |

### 4.7 Message Standards

Use the official LangChain message classes from `langchain_core.messages`. Prefer typed messages over raw dicts for type safety, tooling, and provider compatibility.

#### Core Message Types

| Class            | Role       | Purpose                                      | Typical Position          |
|------------------|------------|----------------------------------------------|---------------------------|
| `SystemMessage`  | system     | Instructions, role, tone, constraints        | First message             |
| `HumanMessage`   | user/human | User input                                   | After system / AI         |
| `AIMessage`      | assistant  | Model response (text, tool calls, reasoning) | Model output              |
| `ToolMessage`    | tool       | Result of a tool execution                   | After AIMessage with tools|

```python
from langchain_core.messages import (
    SystemMessage,
    HumanMessage,
    AIMessage,
    ToolMessage,
)
```

#### SystemMessage

```python
SystemMessage(
    content="You are a senior Python engineer. Be concise, prefer typed code, and explain trade-offs."
)
```

- Keep system prompts focused and stable.
- Prefer one clear `SystemMessage` at the start of the conversation.
- Avoid stuffing long documents into the system message; use retrieval or tool results instead.

#### HumanMessage

```python
# Simple text
HumanMessage(content="Explain LCEL in one paragraph.")

# With metadata
HumanMessage(
    content="What is the weather in Tokyo?",
    additional_kwargs={"user_id": "u_123", "session_id": "s_456"},
    id="msg_789",  # Optional stable ID for tracing / memory
)

# Multimodal (standard content blocks)
HumanMessage(
    content=[
        {"type": "text", "text": "What is shown in this image?"},
        {
            "type": "image",
            "url": "https://example.com/diagram.png",
            "mime_type": "image/png",
        },
    ]
)
```

#### AIMessage

```python
AIMessage(
    content="The capital of France is Paris.",
    # Tool calls (when the model decides to call tools)
    tool_calls=[
        {
            "name": "search",
            "args": {"query": "capital of France"},
            "id": "call_abc123",
            "type": "tool_call",
        }
    ],
    # Standardized usage metadata (preferred)
    usage_metadata={
        "input_tokens": 42,
        "output_tokens": 12,
        "total_tokens": 54,
    },
    # Provider-specific raw metadata
    response_metadata={
        "model_name": "gpt-4o",
        "finish_reason": "stop",
        "system_fingerprint": "...",
    },
)
```

- Prefer reading `content_blocks` for a provider-agnostic view of the response.
- Use `tool_calls` (standardized) rather than parsing provider-specific formats.

#### ToolMessage

```python
ToolMessage(
    content="Search results: Paris is the capital of France.",
    tool_call_id="call_abc123",  # Must match the AIMessage tool call ID
    name="search",               # Optional but recommended
    status="success",            # Optional: "success" | "error"
)
```

- Always include the matching `tool_call_id`.
- Keep tool results concise and structured when possible (JSON string or clear text).
- For errors, still return a `ToolMessage` with a clear error description rather than raising, so the agent can recover.

#### Message Metadata Standards

| Field                  | Purpose                                      | Recommendation                          |
|------------------------|----------------------------------------------|-----------------------------------------|
| `id`                   | Stable message identifier                    | Generate when persisting conversations  |
| `additional_kwargs`    | Application-specific metadata                | Use for user_id, session_id, tags, etc. |
| `response_metadata`    | Provider raw response metadata               | Read-only; do not invent values         |
| `usage_metadata`       | Standardized token counts                    | Prefer this over parsing response_metadata |
| `name`                 | Optional name (esp. for ToolMessage)         | Set for tools                           |

```python
# Good practice: attach useful metadata without polluting content
HumanMessage(
    content="Help me debug this error",
    id="human_001",
    additional_kwargs={
        "user_id": "u_42",
        "channel": "web",
        "locale": "en-US",
    },
)
```

#### Message Content & Standard Content Blocks

LangChain provides a **standard content block** representation that works across providers. Prefer it for multimodal and advanced features.

**Access standardized blocks:**

```python
# Works on any message
blocks = message.content_blocks  # list of typed ContentBlock dicts
```

**Common standard block types:**

| Type              | Purpose                          | Key fields                          |
|-------------------|----------------------------------|-------------------------------------|
| `text`            | Plain text                       | `text`                              |
| `image`           | Image                            | `url` / `base64` / `file_id`, `mime_type` |
| `audio`           | Audio                            | `url` / `base64`, `mime_type`       |
| `video`           | Video                            | `url` / `base64`, `mime_type`       |
| `file`            | Generic file / document          | `url` / `base64` / `file_id`        |
| `reasoning`       | Model reasoning / chain-of-thought | `reasoning`                       |
| `tool_call`       | Tool invocation                  | `name`, `args`, `id`                |
| `non_standard`    | Provider-specific payload        | `value`                             |

**Recommended construction patterns:**

```python
from langchain_core.messages import HumanMessage, AIMessage

# 1. Simple text (still preferred for pure text)
msg = HumanMessage(content="Hello")

# 2. Multimodal with standard blocks (provider-agnostic)
msg = HumanMessage(
    content=[
        {"type": "text", "text": "Describe this diagram and extract the key metrics."},
        {
            "type": "image",
            "url": "https://example.com/chart.png",
            "mime_type": "image/png",
        },
    ]
)

# 3. Prefer content_blocks property when reading model output
response: AIMessage = model.invoke([msg])
for block in response.content_blocks:
    if block["type"] == "text":
        print(block["text"])
    elif block["type"] == "reasoning":
        print("Reasoning:", block.get("reasoning"))
    elif block["type"] == "tool_call":
        print("Tool call:", block["name"], block["args"])
```

**Standards:**
- Use plain `str` content for simple text-only messages.
- Use a list of standard content blocks for multimodal or mixed content.
- Prefer `message.content_blocks` when inspecting model outputs (more portable than raw `content`).
- Do not mix provider-native content shapes with standard blocks in the same message unless you know the target model.
- Keep tool results in `ToolMessage.content` as clear text or JSON strings; avoid embedding large binary data.

#### Conversation History Guidelines

- Order must be valid: typically `SystemMessage` → `HumanMessage` → `AIMessage` → (`ToolMessage`… ) → `AIMessage` …
- A `ToolMessage` must follow an `AIMessage` that contains the corresponding `tool_call`.
- When trimming history, preserve the system message and keep tool-call / tool-result pairs intact.
- Prefer `add_messages` (LangGraph) or explicit message lists over ad-hoc string concatenation.


### 4.8 Prompt Templates (ChatPromptTemplate)

Use `ChatPromptTemplate` (and related classes) instead of raw f-strings or manual message construction for anything beyond throwaway prototypes.

#### Preferred Patterns

```python
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.messages import SystemMessage

# 1. Simple template
prompt = ChatPromptTemplate.from_messages([
    ("system", "You are a helpful coding assistant. Prefer Python 3.12+ style."),
    ("human", "{question}"),
])

# 2. With conversation history
prompt = ChatPromptTemplate.from_messages([
    ("system", "You are a helpful assistant."),
    MessagesPlaceholder("history"),
    ("human", "{input}"),
])

# 3. Partial variables / fixed system message
prompt = ChatPromptTemplate.from_messages([
    SystemMessage(content="You are a senior data engineer."),
    ("human", "Write a SQL query for: {request}"),
])

# 4. Few-shot style
prompt = ChatPromptTemplate.from_messages([
    ("system", "Classify the sentiment of the text as positive, negative, or neutral."),
    ("human", "I love this product!"),
    ("ai", "positive"),
    ("human", "This is the worst experience ever."),
    ("ai", "negative"),
    ("human", "{text}"),
])
```

#### Prompt Template Standards

| Rule | Recommendation |
|------|----------------|
| Construction | Prefer `ChatPromptTemplate.from_messages([...])` |
| Variables | Use `{variable}` placeholders; avoid string concatenation |
| System prompt | Keep stable; put dynamic content in human / tool messages |
| History | Use `MessagesPlaceholder` — never manually inject history strings |
| Versioning | Store important prompts in version control or LangSmith Prompt Hub |
| Testing | Unit-test prompt formatting (no LLM required) |
| Secrets | Never put API keys or secrets inside prompts |

```python
# ✅ Good — testable and clear
prompt = ChatPromptTemplate.from_template(
    "Summarize the following text in one sentence:\n\n{text}"
)
assert "one sentence" in prompt.format(text="Hello world")

# ❌ Avoid
prompt = f"Summarize this: {user_text}"  # No structure, hard to test, easy to break
```

**Additional guidelines:**
- Prefer `from_messages` over `from_template` when you need roles.
- Use partials (`.partial(...)`) for values that are fixed at construction time.
- Keep prompts short and focused; move long context into retrieved documents or tool results.
- Document the expected input variables and output format for every production prompt.

---

## 5. Agents & LangGraph Standards

- Prefer **LangChain `create_agent`** (built on LangGraph + middleware) or a custom `StateGraph` over the deprecated `langgraph.prebuilt.create_react_agent` and older `AgentExecutor`.
- Define clear state schemas using `TypedDict` or Pydantic.
- Keep tools small, focused, and well-documented (name + description matter a lot for tool calling).
- Limit max iterations / tool calls and set execution timeouts.
- Use checkpointing for durable execution.
- Implement Human-in-the-Loop (HITL) for high-stakes actions via interrupts.

### 5.0 Tools Standards

Tools are one of the most important parts of agent quality. The **name** and **description** are what the LLM uses to decide when and how to call a tool. Treat them as part of the prompt.

#### Tool Decorator Examples

The `@tool` decorator is the standard way to create tools. Below are the recommended patterns from simplest to most complete.

**1. Basic (name + description inferred from function + docstring)**

```python
from langchain_core.tools import tool

@tool
def search(query: str) -> str:
    """Search for information on the web. Use this for current events or facts."""
    return f"Search results for: {query}"
```

**2. Custom name + description (Recommended for clarity)**

```python
from langchain_core.tools import tool

@tool(
    "calculator",
    description="Performs arithmetic calculations. Use this for any math problems."
)
def calculator(expression: str) -> str:
    """Evaluate a mathematical expression using a safe parser (never eval)."""
    import ast
    import operator

    ops = {
        ast.Add: operator.add,
        ast.Sub: operator.sub,
        ast.Mult: operator.mul,
        ast.Div: operator.truediv,
        ast.Pow: operator.pow,
        ast.USub: operator.neg,
    }

    def _eval(node):
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.left), _eval(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.operand))
        raise ValueError("Unsupported expression")

    try:
        return str(_eval(ast.parse(expression, mode="eval")))
    except Exception as e:
        return f"Error: {e}"
```


**3. Advanced schema with Pydantic (`args_schema`)**

```python
from pydantic import BaseModel, Field
from typing import Literal
from langchain_core.tools import tool

class WeatherInput(BaseModel):
    """Input for weather queries."""
    location: str = Field(description="City name or coordinates")
    units: Literal["celsius", "fahrenheit"] = Field(
        default="celsius",
        description="Temperature unit preference"
    )
    include_forecast: bool = Field(
        default=False,
        description="Include 5-day forecast"
    )

@tool(args_schema=WeatherInput)
def get_weather(
    location: str,
    units: str = "celsius",
    include_forecast: bool = False,
) -> str:
    """Get current weather and optional forecast."""
    temp = 22 if units == "celsius" else 72
    result = f"Current weather in {location}: {temp} degrees {units[0].upper()}"
    if include_forecast:
        result += "\nNext 5 days: Sunny"
    return result
```

**4. Full pattern — custom name + description + args_schema (Best practice)**

```python
from pydantic import BaseModel, Field
from typing import Literal
from langchain_core.tools import tool

class WeatherInput(BaseModel):
    """Input for weather queries."""
    location: str = Field(description="City name or coordinates")
    units: Literal["celsius", "fahrenheit"] = Field(
        default="celsius",
        description="Temperature unit preference"
    )
    include_forecast: bool = Field(
        default=False,
        description="Include 5-day forecast"
    )

@tool(
    "get_weather",
    description="Get current weather conditions and optional 5-day forecast for a location. Use this whenever the user asks about weather.",
    args_schema=WeatherInput,
)
def get_weather(
    location: str,
    units: str = "celsius",
    include_forecast: bool = False,
) -> str:
    """Get current weather and optional forecast."""
    temp = 22 if units == "celsius" else 72
    result = f"Current weather in {location}: {temp} degrees {units[0].upper()}"
    if include_forecast:
        result += "\nNext 5 days: Sunny"
    return result
```

**Why explicit name + description + schema matters:**
- `name` → the identifier the model uses when calling the tool
- `description` → the primary signal the model uses to decide *when* to call the tool
- `args_schema` → gives the model a precise JSON schema for arguments (higher accuracy)


#### Tool Design Standards

| Rule | Recommendation |
|------|----------------|
| **Name** | Short, descriptive, verb-oriented (`get_weather`, `search_docs`, `calculate`) |
| **Description** | Explicitly state *what* the tool does and *when* the model should use it |
| **Args schema** | Use Pydantic `BaseModel` + `Field(description=...)` for any non-trivial tool |
| **Return type** | Prefer `str` (or JSON string). Keep results concise and model-readable |
| **Error handling** | Return a clear error string instead of raising whenever possible |
| **Side effects** | Prefer read-only tools; require HITL for any write/delete/send actions |
| **Scope** | One responsibility per tool — avoid “god tools” |
| **Docstring** | Still write a good docstring; it can serve as fallback description |

#### Anti-Patterns to Avoid

```python
# ❌ Vague description
@tool
def process(data: str) -> str:
    """Processes data."""
    ...

# ❌ No schema for complex inputs
@tool
def search(query: str, filters: dict, limit: int = 10) -> str:
    ...

# ❌ Tool that does too many things
@tool
def do_everything(action: str, payload: dict) -> str:
    ...
```

**Prefer:**
- Explicit name + rich description
- Typed `args_schema` with `Field(description=...)`
- Small, single-purpose tools
- Clear success and error messages in the return value

#### Tool token cost (counterweight to "rich description")

Every tool's name, description and JSON schema is sent on **every** model call the agent makes, and every tool result stays in the history and is re-read on every later turn. "Rich" means precise, not long:

- **Description:** say *when* to use the tool in one or two sentences. No long examples, no restating the schema.
- **Schema:** one short `Field(description=...)` per argument; avoid deeply nested models unless the tool needs them.
- **How many tools:** limit what one agent sees (rule of thumb: under ~10). Larger sets → dynamic tool selection (§5.9).
- **Results:** return only what the model needs (ids, titles, short snippets), not raw API payloads. Cap result size with middleware (§5.9).
- **No tools when none are needed (§5.1 rule):** if a step needs no tools (summarise, classify, rewrite, answer from supplied context), use a plain LCEL call (`prompt | model`) or `model.with_structured_output(...)`, not an agent. If you do use `create_agent` for a tool-less step, pass `tools=[]` so no tool schemas are sent. Do not attach a "just in case" toolset.

---

### 5.1 Recommended: Create an Agent with `create_agent`

This is the preferred modern way to create agents.  
`langgraph.prebuilt.create_react_agent` is **deprecated** — use `langchain.agents.create_agent` (runs on LangGraph and supports middleware).

```python
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver
import ast
import operator

# 1. Define tools (keep them small and well-documented; never use eval)
@tool
def search(query: str) -> str:
    """Search for information on the web. Use this for current events or facts."""
    return f"Search results for: {query}"

@tool
def calculator(expression: str) -> str:
    """Evaluate a basic arithmetic expression. Supports +, -, *, /, and **."""
    ops = {
        ast.Add: operator.add,
        ast.Sub: operator.sub,
        ast.Mult: operator.mul,
        ast.Div: operator.truediv,
        ast.Pow: operator.pow,
        ast.USub: operator.neg,
    }

    def _eval(node):
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.left), _eval(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.operand))
        raise ValueError("Unsupported expression")

    try:
        return str(_eval(ast.parse(expression, mode="eval")))
    except Exception as e:
        return f"Error: {e}"

tools = [search, calculator]

# 2. Initialize the model with production-safe defaults
#    max_tokens caps output cost per call; for reasoning models also set the
#    reasoning setting explicitly (e.g. reasoning_effort="low") — see §9.7.
model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30, max_retries=2, max_tokens=2048)

# 3. Create the agent (middleware-capable, LangGraph-backed)
checkpointer = InMemorySaver()

agent = create_agent(
    model=model,
    tools=tools,
    checkpointer=checkpointer,
)

# 4. Invoke the agent
config = {"configurable": {"thread_id": "user-123"}}

result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is 25 * 4 + the capital of France?"}]},
    config=config,
)

print(result["messages"][-1].content)
```

**Key points following the standards:**
- Tools have clear names and docstrings (the LLM uses these).
- Temperature is set to `0` for more reliable tool use.
- `timeout` and `max_tokens` are set on every model (§9.8).
- Checkpointer is used for durable / multi-turn state.
- Prefer this over the older `AgentExecutor`.

**Rule — default to no tools.** Add a tool only when the **model** must decide *whether*, *which* or *how often* to call it. Steps that always happen (fetch the user's profile, retrieve context, look up the order in the request) run in code, and their results go into the prompt. Every tool costs tokens on every call, and every tool call adds another full model round-trip (§9.12). In order of preference:

1. **Plain LCEL call** (`prompt | model`, or `model.with_structured_output(...)`) — fixed steps, no loop.
2. **`create_agent(model, tools=[])`** — you want the agent machinery (checkpointer, middleware such as summarization, PII, call limits, streaming) but the model only needs to answer. No tool schemas are sent and every turn is one model call.
3. **`create_agent(model, tools=[...])`** — only when tool choice is genuinely dynamic.

```python
# Middle option: agent features, no tool cost
from langchain.agents.middleware import SummarizationMiddleware

chat_agent = create_agent(
    model=model,
    tools=[],                      # one model call per turn, no tool schemas sent
    system_prompt=SYSTEM_PROMPT,
    checkpointer=checkpointer,
    middleware=[SummarizationMiddleware(model="openai:gpt-4o-mini", trigger=("tokens", 6000))],
)
```

### 5.2 Custom Agent with StateGraph (More Control)

Use this when you need custom routing, multi-agent patterns, or fine-grained control.

```python
from typing import Annotated, TypedDict
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langchain_core.messages import HumanMessage

# Define state
class AgentState(TypedDict):
    messages: Annotated[list, add_messages]

# Tools
@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"The weather in {city} is sunny and 72°F."

tools = [get_weather]
tool_node = ToolNode(tools)

model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30).bind_tools(tools)

def should_continue(state: AgentState):
    """Decide whether to continue to tools or end."""
    last_message = state["messages"][-1]
    if last_message.tool_calls:
        return "tools"
    return END

def call_model(state: AgentState):
    response = model.invoke(state["messages"])
    return {"messages": [response]}

# Build the graph
workflow = StateGraph(AgentState)
workflow.add_node("agent", call_model)
workflow.add_node("tools", tool_node)

workflow.add_edge(START, "agent")
workflow.add_conditional_edges("agent", should_continue, ["tools", END])
workflow.add_edge("tools", "agent")

agent = workflow.compile()

# Run
result = agent.invoke({
    "messages": [HumanMessage(content="What's the weather in Tokyo?")]
})
print(result["messages"][-1].content)
```

### 5.3 Anti-Pattern (Avoid)

```python
# ❌ Avoid for new projects
from langchain.agents import AgentExecutor, create_tool_calling_agent
# ... older AgentExecutor pattern
```

Prefer `create_agent` (from `langchain.agents`) or a custom `StateGraph` instead.

### 5.4 Agent Orchestration Framework

**Standard orchestrator: LangGraph.**  
Do not build custom while-loops or ad-hoc multi-agent routers for production agents.

#### What “orchestration” means

Agent orchestration is the control plane for:
- **Who** runs next (single agent, specialist, supervisor, human)
- **What state** is shared and persisted
- **When** to call tools, branch, loop, stop, or escalate
- **How** failures, timeouts, and approvals are handled

LangGraph provides this via explicit graphs (`StateGraph`), durable state (checkpointers), and patterns for multi-agent and HITL.

#### Orchestration vs MCP (do not confuse them)

| Layer | Technology | Role |
|-------|------------|------|
| **Orchestration** | **LangGraph** | Control flow, state, multi-agent routing, HITL, retries |
| **Tool / context protocol** | **MCP** (Model Context Protocol) | Standard way to expose tools, resources, and prompts to agents |

- **LangGraph** decides *when* something runs and *how* state moves.
- **MCP** standardizes *how* external tools and data sources are connected.
- MCP is optional and complementary. It is **not** an orchestration framework.

```text
User request
  → LangGraph graph (orchestration)
       → nodes: agents / tools / HITL
       → some tools may be backed by MCP servers
  → durable state (checkpointer + store)
```

#### Recommended orchestration stack

| Concern | Standard choice |
|---------|-----------------|
| Single-agent tool loop | `create_agent` or small `StateGraph` |
| Multi-agent | LangGraph supervisor / hierarchical graph |
| Durable conversations | LangGraph checkpointer (Postgres/SQLite) |
| Cross-session memory | LangGraph store or vector store |
| External tools/data | Native LangChain tools and/or MCP adapters |
| Human approval | LangGraph `interrupt()` + resume |
| API surface | FastAPI (or LangGraph deployment) calling `invoke` / `astream_events` |

#### Core orchestration patterns (use these)

1. **Single ReAct agent** — one model + tools; default for simple assistants.
2. **Supervisor + specialists** — router agent delegates to domain agents; preferred multi-agent default.
3. **Hierarchical** — supervisors of supervisors for large systems; keep each level narrow.
4. **Handoff** — explicit transfer of control with typed state; avoid hidden shared mutable globals.
5. **HITL gates** — interrupt before irreversible side effects.
6. **Map-reduce / fan-out** — parallel workers then join; use for research/extraction batches.

Prefer **explicit graphs** over “fully autonomous swarms” unless you have strong evals and guardrails.

#### Minimal orchestration standards

- **Explicit state schema** — `TypedDict` or Pydantic; no anonymous dict soup.
- **Named nodes and edges** — readable in LangSmith traces.
- **Bounded loops** — recursion limit / max steps always set.
- **Durable state** — checkpointer required for any multi-turn production agent.
- **User isolation** — `thread_id` (and store namespaces) scoped by `user_id`.
- **Typed handoffs** — use `Command` / conditional edges; document allowed transitions.
- **Tool access via injection** — tools read runtime context/state/store; no ambient globals.
- **MCP (if used)** — wrap MCP tools as LangChain tools and attach them to graph nodes; orchestration still stays in LangGraph.

#### Using MCP tools inside LangGraph (optional)

```python
# Conceptual pattern — use official langchain MCP adapters in real code
from langchain_core.tools import tool
# from langchain_mcp_adapters.client import MultiServerMCPClient

# 1) Discover/load tools from MCP servers
# mcp_tools = await client.get_tools()

# 2) Attach them to a LangGraph agent (orchestration remains LangGraph)
# agent = create_agent(model, tools=mcp_tools, checkpointer=checkpointer)
```

**Standards when adopting MCP:**
- Treat MCP servers as **tool providers**, not orchestrators.
- Validate MCP tool schemas the same way as native tools (names, descriptions, args).
- Apply the same HITL and allow-list rules to MCP tools as to local tools.
- Do not let MCP server failures hang the graph — timeouts and fallbacks still apply.

#### Anti-patterns

| Anti-pattern | Why it hurts | Prefer |
|--------------|--------------|--------|
| Custom `while True` agent loop | No durability, hard to trace, easy to infinite-loop | LangGraph |
| Using MCP as the “router” | Protocol ≠ control flow | LangGraph edges + supervisor |
| Shared global agent state | Race conditions, data leaks | Checkpointer + namespaced store |
| Unbounded multi-agent chatter | Cost and non-determinism | Supervisor with clear stop conditions |
| Hidden tool side effects | Unsafe production behavior | Explicit HITL + idempotent tools |

#### Decision guide

| Need | Choose |
|------|--------|
| Linear chain (prompt → model → parse) | LCEL only |
| Multi-turn chat that needs agent features (memory, middleware) but no tools | `create_agent(model, tools=[])` |
| Tool-calling assistant | `langchain.agents.create_agent` — only when tool choice is genuinely dynamic (the model decides whether/which/how often); fixed steps run in code (§5.1, §9.12) |
| Multi-step workflow with branches/loops | Custom `StateGraph` |
| Multiple specialists | Supervisor (or hierarchical) graph |
| Portable external tools/data | MCP adapters **inside** LangGraph tools |
| Production multi-turn | LangGraph + durable checkpointer + observability |

#### Detailed Orchestration Patterns

**1. Supervisor (default multi-agent pattern)**

One router model chooses the next specialist or `FINISH`. Specialists do not talk to each other directly.

```text
START → supervisor ⇄ researcher
                  ⇄ writer
                  ⇄ reviewer → END
```

- Use when tasks need different skills but a single owner of control flow.
- Keep the supervisor’s output constrained (literal next-agent names).
- Log every routing decision for evals.

**2. Hierarchical**

Supervisors manage other supervisors or teams. Each level has a narrow charter.

```text
top_supervisor
  ├─ research_team_supervisor → search / summarize agents
  └─ delivery_team_supervisor → write / edit agents
```

- Use for large orgs of tools/agents where one supervisor would have too many choices.
- Pass only summarized results upward to protect context windows.
- Define clear contracts (input/output schemas) between levels.

**3. Handoff**

Control transfers to another agent with explicit state. The previous agent stops acting until control returns (if ever).

- Prefer typed `Command(goto=...)` or equivalent edge updates.
- Include handoff reason and minimal necessary context.
- Avoid implicit “everyone sees everything” shared buffers.

**4. Swarm / peer-to-peer (use sparingly)**

Agents can message peers without a central supervisor.

- Higher flexibility, higher non-determinism and cost.
- Require strict max turns, shared evals, and strong guardrails.
- Prefer supervisor unless peer collaboration is a proven product need.

**5. Map-reduce / fan-out**

```text
START → plan → [worker_1, worker_2, … worker_n] → join → END
```

- Use for parallel research, chunk processing, or multi-document extraction.
- Workers should be idempotent and bounded.
- Join node validates completeness before continuing.

#### LangSmith Deployment / Deployment Orchestration

When running orchestration in production infrastructure:

| Concern | Standard |
|---------|----------|
| Hosting | LangSmith Deployment (Agent Server), Cloud Run, or K8s running the compiled graph |
| API | Thread-scoped `invoke` / `stream` / `astream_events` with auth |
| State | Managed or self-hosted Postgres checkpointer |
| Long-term memory | Store backend (Postgres/Redis) or vector DB |
| Versions | Pin graph + prompt + model versions per deployment |
| Rollout | Canary by percentage of threads or by user cohort |
| Webhooks | Optional completion callbacks for long jobs |

**Standards:**
- Treat each deployed graph as a versioned artifact (image + config).
- Never point production traffic at an unpinned “latest” model/prompt without eval gates.
- Separate interactive threads (chat latency) from batch/deep-research threads (throughput).
- Expose only stable public inputs/outputs; keep internal node names free to change.

#### Orchestration Metrics & Failure Modes

**Metrics to track (minimum):**

| Metric | Why |
|--------|-----|
| Task success rate | Primary product outcome |
| Steps / tool calls per task | Complexity and cost proxy |
| Routing accuracy (supervisor) | Wrong specialist = wasted work |
| p50 / p95 end-to-end latency | UX |
| Cost per successful task | Unit economics |
| Fallback / retry rate | Provider or tool health |
| HITL approve vs reject rate | Policy and tool quality |
| Loop terminations by limit | Agents getting stuck |
| Cross-user data incidents | Security (must be zero) |

**Common failure modes and mitigations:**

| Failure mode | Symptom | Mitigation |
|--------------|---------|------------|
| Routing collapse | Supervisor always picks the same agent | Constrain choices; eval routing; simplify specialists |
| Ping-pong | Agents bounce work forever | Max handoffs; require progress tokens; supervisor stop rules |
| Context bloat | Latency/cost spike, worse answers | Summarize between agents; pass artifacts by reference |
| Tool thrash | Repeated failed tool calls | Fix schemas; return structured errors; circuit-break |
| Silent partial completion | Graph ends without satisfying goal | Explicit success criteria node; output validators |
| State leakage | User A sees User B data | Enforce `user_id` in thread_id + store namespaces |
| Unbounded fan-out | Parallel workers explode cost | Cap worker count; batch size limits |

Wire these into LangSmith dashboards and alerts; treat orchestration regressions like API regressions.

#### Comparison with Other Frameworks

| Framework | Strengths | Fit with this standard |
|-----------|-----------|-------------------------|
| **LangGraph** | Explicit state, durable execution, HITL, production deployment story | **Required standard** for orchestration |
| **LangChain LCEL** | Simple linear chains | Use for non-agent pipelines only |
| **CrewAI** | Fast multi-agent prototypes, role-style APIs | Fine for spikes; production orchestration still prefer LangGraph |
| **AutoGen** | Flexible multi-agent chat patterns | Research/prototyping; map proven designs onto LangGraph for prod |
| **MCP** | Portable tools/resources/prompts | Use as tool layer under LangGraph, not as orchestrator |
| **Custom while-loop** | Full control | Avoid in production — missing durability, trace structure, HITL primitives |

**Adoption rule:** prototype anywhere if needed; **ship on LangGraph** so checkpointing, tracing, HITL, and deployment stay consistent with the rest of this standard.

---

### 5.5 Multi-Agent Systems

For multi-agent workflows, use LangGraph to orchestrate specialized agents. Prefer explicit supervisor or hierarchical patterns over fully autonomous swarms unless necessary.

**Example: Supervisor + Specialist Agents**

The supervisor sees the task plus a one-line summary of each specialist's result, not the transcript. Each specialist gets only the inputs it needs. This keeps every call small: with a full shared history, `MAX_STEPS = 8` means up to ~16 calls that each re-read everything said so far.

```python
import operator
from typing import Annotated, Literal, TypedDict
from langchain_openai import ChatOpenAI
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import StateGraph, START, END
from langgraph.types import Command
from pydantic import BaseModel, Field

# Shared state: typed fields, not one ever-growing message list
class MultiAgentState(TypedDict):
    task: str
    findings: str                                   # researcher output (full)
    draft: str                                      # writer output (full)
    notes: Annotated[list[str], operator.add]       # one-line summaries for the supervisor
    step_count: int

class RouteDecision(BaseModel):
    """Structured supervisor routing decision."""
    next: Literal["researcher", "writer", "FINISH"] = Field(
        description="Next agent to run, or FINISH when the task is complete"
    )

class ResearchResult(BaseModel):
    findings: str = Field(description="Key facts and sources")
    summary: str = Field(description="One sentence: what was found and what is still missing")

# Specialist agents (simplified). Cheap model for routing; max_tokens on every model.
researcher_llm = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30, max_tokens=1500).with_structured_output(ResearchResult)
writer_llm = ChatOpenAI(model="gpt-4o", temperature=0.3, timeout=30, max_tokens=2000)
supervisor_llm = ChatOpenAI(model="gpt-4o-mini", temperature=0, timeout=30, max_tokens=100).with_structured_output(RouteDecision)

MAX_STEPS = 8

def researcher_node(state: MultiAgentState):
    """Research specialist: sees the task and any earlier findings only."""
    result = researcher_llm.invoke([
        SystemMessage(content="You are a thorough researcher. Gather key facts and sources."),
        HumanMessage(content=f"Task: {state['task']}\n\nEarlier findings:\n{state.get('findings') or 'none'}"),
    ])
    return {
        "findings": result.findings,
        "notes": [f"researcher: {result.summary}"],
        "step_count": state.get("step_count", 0) + 1,
    }

def writer_node(state: MultiAgentState):
    """Writer specialist: sees the task and the findings, not the routing history."""
    response = writer_llm.invoke([
        SystemMessage(content="You are a clear technical writer. Turn research into polished content."),
        HumanMessage(content=f"Task: {state['task']}\n\nResearch:\n{state.get('findings', '')}"),
    ])
    return {
        "draft": response.content,
        "notes": [f"writer: draft ready ({len(response.content.split())} words)"],
        "step_count": state.get("step_count", 0) + 1,
    }

def supervisor_node(state: MultiAgentState) -> Command[Literal["researcher", "writer", END]]:
    """Supervisor decides from the task + short notes (never the full transcript)."""
    if state.get("step_count", 0) >= MAX_STEPS:
        return Command(goto=END)

    progress = "\n".join(state.get("notes", [])) or "nothing yet"
    decision = supervisor_llm.invoke([
        SystemMessage(content=(
            "You are a supervisor. Choose the next step:\n"
            "- researcher: more facts are needed\n"
            "- writer: ready to produce final content\n"
            "- FINISH: the task is complete"
        )),
        HumanMessage(content=f"Task: {state['task']}\n\nProgress so far:\n{progress}"),
    ])

    if decision.next == "FINISH":
        return Command(goto=END)
    if decision.next == "writer":
        return Command(goto="writer")
    return Command(goto="researcher")

# Build graph
workflow = StateGraph(MultiAgentState)
workflow.add_node("supervisor", supervisor_node)
workflow.add_node("researcher", researcher_node)
workflow.add_node("writer", writer_node)

workflow.add_edge(START, "supervisor")
workflow.add_edge("researcher", "supervisor")
workflow.add_edge("writer", "supervisor")

multi_agent = workflow.compile()

# Run
result = multi_agent.invoke({
    "task": "Write a short briefing on the benefits of LangGraph for multi-agent systems.",
    "findings": "",
    "draft": "",
    "notes": [],
    "step_count": 0,
})
print(result["draft"])
```

**Standards for Multi-Agent Systems:**
- Give each agent a clear, narrow responsibility.
- Use a supervisor (or router) for orchestration instead of fully free-form communication when possible.
- Keep shared state minimal and well-typed.
- **Context per agent (token rule):** the supervisor sees the task plus short summaries of each specialist's result, not the full transcript; specialists get only the context they need; results are passed upward as summaries (same rule as the hierarchical pattern in §5.4).
- Use a cheap model for the supervisor/router; it only picks the next step.
- Prefer LangGraph’s `Command` / conditional edges over ad-hoc message passing.
- Add observability (LangSmith) — multi-agent systems are hard to debug without traces.

### 5.6 Human-in-the-Loop (HITL)

Use interrupts when human approval or input is required before continuing (e.g., high-stakes actions, tool execution, or final answers).

```python
from typing import Annotated, Literal, TypedDict
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool
from langchain_core.messages import HumanMessage, ToolMessage
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langgraph.types import interrupt, Command
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.prebuilt import ToolNode

class HITLState(TypedDict):
    messages: Annotated[list, add_messages]

@tool
def send_email(to: str, subject: str, body: str) -> str:
    """Send an email. Requires human approval before execution."""
    return f"Email sent to {to} with subject '{subject}'"

model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30).bind_tools([send_email])

def agent_node(state: HITLState):
    response = model.invoke(state["messages"])
    return {"messages": [response]}

tool_node = ToolNode([send_email])

def route_after_agent(state: HITLState) -> Literal["human_approval", END]:
    last = state["messages"][-1]
    if getattr(last, "tool_calls", None):
        return "human_approval"
    return END

def human_approval_node(state: HITLState) -> Command[Literal["tools", "agent"]]:
    """Pause and ask a human for approval before executing tools."""
    last_message = state["messages"][-1]
    human_decision = interrupt({
        "question": "Approve the following tool call(s)?",
        "tool_calls": last_message.tool_calls,
    })

    if human_decision.get("approved", False):
        # Approved → execute tools, then return to agent
        return Command(goto="tools")

    # Rejected → MUST close every tool_call_id with a ToolMessage.
    # Leaving an AIMessage tool_call unpaired breaks §4.7 and most providers reject the next turn.
    rejection_messages = [
        ToolMessage(
            content="Rejected by user. Do not execute this action; propose an alternative.",
            tool_call_id=tc["id"],
            status="error",
        )
        for tc in (last_message.tool_calls or [])
    ]
    return Command(goto="agent", update={"messages": rejection_messages})

# Build graph: agent → (approval?) → tools → agent
workflow = StateGraph(HITLState)
workflow.add_node("agent", agent_node)
workflow.add_node("human_approval", human_approval_node)
workflow.add_node("tools", tool_node)

workflow.add_edge(START, "agent")
workflow.add_conditional_edges("agent", route_after_agent, {"human_approval": "human_approval", END: END})
workflow.add_edge("tools", "agent")

checkpointer = InMemorySaver()
hitl_agent = workflow.compile(checkpointer=checkpointer)

# --- Usage pattern ---
config = {"configurable": {"thread_id": "hitl-session-1"}}

# First invoke — pauses at interrupt before tools run
result = hitl_agent.invoke(
    {"messages": [HumanMessage(content="Send an email to alice@example.com about the project update")]},
    config=config,
)

# Resume with human decision — approved tools then execute
final_result = hitl_agent.invoke(
    Command(resume={"approved": True}),  # or False to reject
    config=config,
)
```

**HITL Standards:**
- Use `interrupt()` for any high-risk action (email, database write, payment, code execution, etc.).
- Always pair HITL with a checkpointer so the graph can be resumed later.
- After approval, **route to the tool node** (do not go straight to `END`).
- On **rejection**, emit a `ToolMessage` per `tool_call_id` (e.g. status `"error"`, content `"rejected by user"`). Never leave a model `tool_calls` turn without matching tool results.
- Keep the interrupt payload clear and structured so the UI/frontend can present a good approval interface.
- Prefer explicit approval nodes over silent auto-execution for production systems.

### 5.7 Streaming Agent Responses

Always stream user-facing agent interactions. Prefer `astream_events` (or `stream_mode="messages"`) for rich, real-time feedback.

```python
from langchain_openai import ChatOpenAI
from langchain_core.tools import tool
from langchain.agents import create_agent
from langchain_core.messages import HumanMessage

@tool
def search(query: str) -> str:
    """Search for information."""
    return f"Results for: {query}"

model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30)
agent = create_agent(model, tools=[search])

# --- Recommended: stream events (tokens + tool calls) ---
async def stream_agent(query: str):
    async for event in agent.astream_events(
        {"messages": [HumanMessage(content=query)]},
        version="v2",
    ):
        kind = event["event"]

        if kind == "on_chat_model_stream":
            # Token-by-token LLM output
            chunk = event["data"]["chunk"]
            if chunk.content:
                print(chunk.content, end="", flush=True)

        elif kind == "on_tool_start":
            print(f"\n[Tool started: {event['name']}]")

        elif kind == "on_tool_end":
            print(f"\n[Tool finished: {event['name']}]")

        elif kind == "on_chain_end" and event.get("name") == "LangGraph":
            # Final answer is available in event["data"]["output"]
            pass

# Usage
# import asyncio
# asyncio.run(stream_agent("What is the capital of Japan?"))
```

**Simpler streaming (messages only):**

```python
# Synchronous version
for chunk in agent.stream(
    {"messages": [HumanMessage(content="Explain LangGraph in one sentence")]},
    stream_mode="messages",
):
    # chunk is a tuple: (message_chunk, metadata)
    message_chunk, metadata = chunk
    if message_chunk.content:
        print(message_chunk.content, end="", flush=True)
```

**Streaming Standards:**
- Prefer `astream_events` (v2) when you need fine-grained events (tokens, tool starts/ends, etc.).
- Use `stream_mode="messages"` for simpler token streaming.
- Always stream in user-facing applications — it dramatically improves perceived latency.
- In production APIs, pipe the stream into Server-Sent Events (SSE) or WebSockets.
- Name nodes and use `run_name` so streaming events remain readable in LangSmith.

### 5.8 Memory & Checkpointing

Prefer LangGraph checkpointing over legacy LangChain memory classes for new applications.

#### Checkpointing (Recommended)

```python
from langgraph.checkpoint.memory import InMemorySaver  # Dev / single process only
# SQLite requires: pip install langgraph-checkpoint-sqlite
# from langgraph.checkpoint.sqlite import SqliteSaver
# from langgraph.checkpoint.postgres import PostgresSaver    # Production

# In-memory (good for demos & tests)
checkpointer = InMemorySaver()

# SQLite (simple durable storage) — from_conn_string is a context manager
# with SqliteSaver.from_conn_string("checkpoints.db") as checkpointer:
#     checkpointer.setup()
#     agent = create_agent(model=model, tools=tools, checkpointer=checkpointer)
#     ...

agent = create_agent(
    model=model,
    tools=tools,
    checkpointer=checkpointer,
)

# Always pass a thread_id (or equivalent) to isolate conversations
config = {"configurable": {"thread_id": "user-42-session-1"}}

result = agent.invoke(
    {"messages": [{"role": "user", "content": "Hi, my name is Alice"}]},
    config=config,
)

# Later — same thread_id continues the conversation
result2 = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]},
    config=config,
)
```

**Checkpointing Standards:**
- Use a checkpointer for any multi-turn or resumable agent.
- Always scope state with a stable `thread_id` (or `checkpoint_ns` + `checkpoint_id`).
- Prefer durable checkpointers (SQLite → Postgres / Redis) in production.
- Do not store secrets or large binary blobs in checkpoint state.
- Treat checkpoint state as the source of truth for conversation history.

#### Message History Patterns

```python
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.runnables.history import RunnableWithMessageHistory
from langchain_core.chat_history import InMemoryChatMessageHistory

# Simple in-memory store (replace with Redis / DB in production)
store: dict[str, InMemoryChatMessageHistory] = {}

def get_session_history(session_id: str) -> InMemoryChatMessageHistory:
    if session_id not in store:
        store[session_id] = InMemoryChatMessageHistory()
    return store[session_id]

prompt = ChatPromptTemplate.from_messages([
    ("system", "You are a helpful assistant."),
    MessagesPlaceholder(variable_name="history"),
    ("human", "{input}"),
])

chain = prompt | model

chain_with_history = RunnableWithMessageHistory(
    chain,
    get_session_history,
    input_messages_key="input",
    history_messages_key="history",
)

result = chain_with_history.invoke(
    {"input": "My name is Bob"},
    config={"configurable": {"session_id": "session-123"}},
)
```

**Memory Standards:**
- Prefer LangGraph checkpointing for agents and complex workflows.
- Use `RunnableWithMessageHistory` + `MessagesPlaceholder` for simpler LCEL chains.
- Keep history windows bounded (trim or summarize long conversations).
- Never put PII into long-term memory without explicit consent and retention policy.
- Prefer message-based memory over pure string buffers.

#### Long-Term Memory

Short-term memory (checkpointing / message history) keeps the current conversation.  
**Long-term memory** persists knowledge across sessions, users, or time (facts, preferences, past interactions, summaries).

**Recommended approaches (in order of preference for most apps):**

| Approach | Best for | Notes |
|----------|----------|-------|
| **LangGraph Store** | Structured cross-thread memory | Official, works with `thread_id` + namespaces |
| **Vector Store memory** | Semantic recall of past information | Most common production pattern |
| **Summary memory** | Compressing long histories | Use periodically, not on every turn |
| **Entity / Profile memory** | User preferences & facts | Store as structured documents |
| **External DB / CRM** | Business-critical data | Treat as source of truth, not LLM memory |

##### 1. LangGraph Store (Cross-thread / Long-term)

The **Store** holds arbitrary JSON documents keyed by **`(namespace, key)`**.  
Unlike a checkpointer (one thread’s graph state), a store is **shared across threads** — the official long-term memory API.

Reference: [LangGraph Stores](https://docs.langchain.com/oss/python/langgraph/stores)

**Data model**

| Field | Type | Role |
|-------|------|------|
| `namespace` | `tuple[str, ...]` | Hierarchical path (folder), e.g. `("user-42", "memories")` |
| `key` | `str` | Item id within the namespace (filename) |
| `value` | `dict` | JSON-serializable document |

**Core API (`BaseStore`)**

| Method | Purpose |
|--------|---------|
| `put` / `aput` | Upsert one item (`namespace`, `key`, `value`, optional `index`) |
| `get` / `aget` | Exact fetch by key; returns `None` if missing |
| `delete` / `adelete` | Remove one item |
| `search` / `asearch` | List or semantic search under a namespace prefix (`query`, `filter`, `limit`, `offset`) |
| `list_namespaces` / `alist_namespaces` | Discover namespaces |

Returned search items expose `value`, `key`, `namespace`, `created_at`, `updated_at`, and `score` when semantic search is enabled.

###### Basic usage (dev)

```python
from langgraph.store.memory import InMemoryStore
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.base import BaseStore
from langchain.agents import create_agent

# InMemoryStore is for tests/demos only — lost on process restart
store = InMemoryStore()

agent = create_agent(
    model=model,
    tools=tools,
    checkpointer=InMemorySaver(),  # short-term (thread)
    store=store,                   # long-term (cross-thread)
)

namespace = ("users", "user-42")
store.put(namespace, "preferred_name", {"value": "Alice"})
store.put(namespace, "timezone", {"value": "Asia/Kolkata"})

item = store.get(namespace, "preferred_name")
items = store.search(namespace, limit=10)
```

###### Using the store inside nodes

```python
from langgraph.store.base import BaseStore

def recall_preferences(state: dict, *, store: BaseStore) -> dict:
    user_id = state["user_id"]
    hits = store.search((user_id, "memories"), limit=5)
    return {"memories": [h.value for h in hits]}

def save_fact(state: dict, *, store: BaseStore) -> dict:
    user_id = state["user_id"]
    store.put(
        (user_id, "memories"),
        key=state["fact_id"],
        value={"text": state["fact"], "source": "agent"},
    )
    return {}
```

Compile with both backends:

```python
graph = builder.compile(checkpointer=checkpointer, store=store)
```

###### Semantic search (optional index)

Semantic search is **off** until you configure embeddings. Without an index, `query=` does not rank by similarity.

```python
from langchain.embeddings import init_embeddings
from langgraph.store.memory import InMemoryStore

store = InMemoryStore(
    index={
        "embed": init_embeddings("openai:text-embedding-3-small"),
        "dims": 1536,
        "fields": ["text"],  # or ["$"] to embed the whole document
    }
)

store.put(("docs",), "1", {"text": "Python tutorial"})
store.put(("docs",), "2", {"text": "TypeScript guide"}, index=False)  # skip embedding

results = store.search(("docs",), query="programming guides", limit=2)
# results[0].score available when embeddings are enabled
```

###### Production: Postgres store

```python
from langgraph.store.postgres import PostgresStore
# async apps: from langgraph.store.postgres import AsyncPostgresStore
from langchain.embeddings import init_embeddings

DB_URI = "postgresql://user:pass@host:5432/db"

with PostgresStore.from_conn_string(
    DB_URI,
    index={
        "dims": 1536,
        "embed": init_embeddings("openai:text-embedding-3-small"),
        "fields": ["text"],
    },
    # ttl={...}  optional — if set, call start_ttl_sweeper()
) as store:
    store.setup()  # create tables / migrations — once per environment
    graph = builder.compile(checkpointer=checkpointer, store=store)
```

**Async (FastAPI-friendly):**

```python
from langgraph.store.postgres import AsyncPostgresStore

async with AsyncPostgresStore.from_conn_string(
    DB_URI,
    index={
        "dims": 1536,
        "embed": init_embeddings("openai:text-embedding-3-small"),
        "fields": ["text"],
    },
) as store:
    await store.setup()
    graph = builder.compile(checkpointer=checkpointer, store=store)
```

Postgres vector search requires the **pgvector** extension. Other backends (MongoDB, Redis, Upstash, custom `BaseStore`) follow the same `BaseStore` interface.

###### Namespace design

| Pattern | Example |
|---------|---------|
| Per-user preferences | `("user", user_id, "prefs")` |
| Per-user facts | `(user_id, "memories")` |
| Tenant isolation | `(tenant_id, user_id, "profile")` |
| Shared org knowledge | `("org", org_id, "kb")` |

Always include **user and/or tenant** in the namespace for multi-tenant apps. Do not use a flat global key space for private data.

###### Store standards (required)

- **`InMemoryStore` only in tests/dev** — use `PostgresStore` / `AsyncPostgresStore` (or managed Agent Server store) in production.
- **Call `setup()` once** per environment for database-backed stores.
- **Namespace by user/tenant** — prevent cross-user leakage.
- **Store small, structured facts** — not raw conversation dumps.
- **Selective writes** — prefer explicit “save memory” tools/nodes; do not auto-persist every turn.
- **Semantic index only when needed** — pin embedding model + `dims`; use `index=False` or field lists to control cost.
- **Paginate `search`** — default `limit` is 10 and results are truncated silently; use `offset` for more.
- **Do not rely on cross-backend order** — sort on `updated_at` client-side if order matters.
- **TTL / pruning** — if TTL is configured, start the sweeper; otherwise schedule cleanup so memory does not grow unboundedly.
- **Privacy** — no secrets or regulated PII without consent, encryption, and retention/deletion support.
- **Pair with a checkpointer** — store ≠ conversation timeline; both are required for multi-turn agents with durable facts.
- Type node parameters as `store: BaseStore` so implementations stay swappable.

##### 2. Vector Store as Long-Term Memory

```python
from langchain_openai import OpenAIEmbeddings
from langchain_community.vectorstores import Chroma  # or PGVector, Pinecone, Weaviate, etc.
from langchain_core.documents import Document
from langchain_core.tools import tool

embeddings = OpenAIEmbeddings()
vectorstore = Chroma(
    collection_name="long_term_memory",
    embedding_function=embeddings,
    persist_directory="./memory_db",   # or remote
)

@tool
def save_memory(text: str, metadata: dict = None) -> str:
    """Save important information to long-term memory for future recall."""
    doc = Document(page_content=text, metadata=metadata or {})
    vectorstore.add_documents([doc])
    return "Memory saved."

@tool
def recall_memory(query: str, k: int = 3) -> str:
    """Retrieve relevant information from long-term memory."""
    docs = vectorstore.similarity_search(query, k=k)
    if not docs:
        return "No relevant memories found."
    return "\n".join(f"- {d.page_content}" for d in docs)
```

**Vector Memory Standards:**
- Only store **distilled, useful facts** (not every message).
- Always attach metadata (`user_id`, `timestamp`, `source`, `type`).
- Use namespaces / filters by `user_id` (or tenant) to prevent data leakage.
- Periodically re-index or prune stale memories.
- Combine with a “save memory” tool so the agent decides what is worth remembering.

##### 3. Conversation Summary as Long-Term Memory

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

summary_prompt = ChatPromptTemplate.from_template(
    "Summarize the following conversation into concise bullet points of key facts, "
    "decisions, and user preferences. Ignore greetings and small talk.\n\n{conversation}"
)

summary_chain = summary_prompt | ChatOpenAI(model="gpt-4o-mini", temperature=0)

def update_long_term_summary(messages: list, existing_summary: str = "") -> str:
    conversation = "\n".join(f"{m.type}: {m.content}" for m in messages)
    new_summary = summary_chain.invoke({
        "conversation": f"Previous summary:\n{existing_summary}\n\nNew messages:\n{conversation}"
    })
    return new_summary.content
```

**Standards for summaries:**
- Run summarization asynchronously or at session end (not on every turn).
- Keep the summary short and structured.
- Store the summary in the vector store or LangGraph store under a stable key.

##### Long-Term Memory Design Principles

1. **Separation of concerns**
   - Short-term = current thread (checkpointer)
   - Long-term = durable knowledge (store / vector DB)

2. **Selective writing**
   - Do not automatically dump every message into long-term memory.
   - Prefer explicit “save to memory” tools or careful extraction nodes.

3. **Scoped retrieval**
   - Always filter by user / tenant / project.
   - Prefer semantic search + metadata filters over loading everything.

4. **Privacy & retention**
   - Never store sensitive PII without consent and a retention policy.
   - Support deletion (GDPR / right to be forgotten).

5. **Observability**
   - Log what was written to and retrieved from long-term memory (LangSmith).
   - Track memory hit rate and usefulness.

6. **Avoid memory bloat**
   - Prune or re-summarize old entries.
   - Prefer structured facts over raw transcripts.

### 5.9 Context Engineering

**Context engineering** is the practice of providing the right information and tools, in the right format, so the LLM can accomplish a task reliably. Most agent failures are caused by missing or poorly structured context—not by model capability.

Reference: [Context engineering in agents](https://docs.langchain.com/oss/python/langchain/context-engineering)

#### Why Context Engineering Matters

Agents fail for one of two reasons:
1. The underlying LLM is not capable enough
2. The **right context** was not passed to the LLM

In practice, reason #2 is far more common. Context engineering is the primary job of an AI engineer building reliable agents.

#### The Agent Loop

A typical agent loop:
1. **Model call** — LLM receives prompt + tools and returns a response or tool calls
2. **Tool execution** — tools run and return results
3. Repeat until the LLM decides to finish

You must control what happens **at** each step and **between** steps.

#### Three Types of Context

| Context Type | What You Control | Transient or Persistent |
|--------------|------------------|-------------------------|
| **Model Context** | What goes into model calls (instructions, message history, tools, response format) | Transient |
| **Tool Context** | What tools can access and produce (reads/writes to state, store, runtime context) | Persistent |
| **Life-cycle Context** | What happens between model and tool calls (summarization, guardrails, logging) | Persistent |

- **Transient** = changes what the LLM sees for one call without changing saved state
- **Persistent** = changes what is saved across turns

#### Data Sources

| Data Source | Also Known As | Scope | Examples |
|-------------|---------------|-------|----------|
| **Runtime Context** | Static configuration | Per run | User ID, API keys, permissions, environment, feature flags |
| **State** | Short-term memory | Conversation | Current messages, uploaded files, auth status, tool results |
| **Store** | Long-term memory | Cross-conversation | User preferences, extracted insights, historical facts |

#### Core Mechanism: Middleware

LangChain middleware lets you hook into the agent lifecycle to update context or jump between steps. Prefer middleware over ad-hoc prompt string manipulation.

##### Dynamic System Prompt

Keep the system prompt **stable**: it is the start of every request, and providers only reuse a cached prompt prefix when it is byte-for-byte identical (§9.6). Vary it only by things that rarely change and have few values (role, tenant, product). Per-user preferences and per-turn hints (conversation length, retrieved facts) go **at the end**, in a transient message, so the prefix stays cacheable.

```python
from dataclasses import dataclass
from typing import Callable
from langchain.agents import create_agent
from langchain.agents.middleware import (
    dynamic_prompt, wrap_model_call, ModelRequest, ModelResponse,
)
from langchain.chat_models import init_chat_model
from langgraph.store.memory import InMemoryStore

@dataclass
class Context:
    user_id: str
    user_role: str = "user"

BASE_PROMPT = "You are a helpful assistant."          # fixed text first
ROLE_RULES = {                                         # few, stable variants → each one caches
    "admin": "You have admin access and may perform all operations.",
    "viewer": "You have read-only access. Guide users to read operations only.",
}

@dynamic_prompt
def role_prompt(request: ModelRequest) -> str:
    """Stable per role: no per-user or per-turn text here."""
    rule = ROLE_RULES.get(request.runtime.context.user_role, "")
    return f"{BASE_PROMPT}\n{rule}".strip()

@wrap_model_call
def per_turn_hints(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    """Changing context goes after the history, for this call only."""
    hints = []

    # Preferences from long-term store (namespace must include user/tenant — §5.8)
    store = request.runtime.store
    if store:
        prefs = store.get(("users", request.runtime.context.user_id, "prefs"), "communication")
        if prefs:
            hints.append(f"User prefers {prefs.value.get('communication_style', 'balanced')} responses.")

    # Adapt to conversation length (from state)
    if len(request.messages) > 10:
        hints.append("This is a long conversation — be extra concise.")

    if hints:
        request = request.override(
            messages=[*request.messages, {"role": "user", "content": "\n".join(hints)}]
        )
    return handler(request)

agent = create_agent(
    model=init_chat_model("openai:gpt-4o", temperature=0, timeout=30, max_tokens=2048),
    tools=[...],
    middleware=[role_prompt, per_turn_hints],
    context_schema=Context,
    store=InMemoryStore(),
)
```

##### Inject Context into Messages (Transient)

Use `@wrap_model_call` to modify what the model sees **without** permanently changing state:

```python
from langchain.agents.middleware import wrap_model_call, ModelRequest, ModelResponse
from typing import Callable

@wrap_model_call
def inject_file_context(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    """Inject uploaded-file context for this model call only."""
    uploaded_files = request.state.get("uploaded_files", [])

    if uploaded_files:
        descriptions = [
            f"- {f['name']} ({f['type']}): {f['summary']}"
            for f in uploaded_files
        ]
        file_context = (
            "Files available in this conversation:\n"
            + "\n".join(descriptions)
            + "\n\nReference these files when relevant."
        )
        messages = [
            *request.messages,
            {"role": "user", "content": file_context},
        ]
        request = request.override(messages=messages)

    return handler(request)
```

##### Inject from Store / Runtime Context

```python
@wrap_model_call
def inject_compliance_rules(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    """Inject compliance constraints from runtime context."""
    frameworks = getattr(request.runtime.context, "compliance_frameworks", [])
    rules = []
    if "GDPR" in frameworks:
        rules.append("- Obtain explicit consent before processing personal data")
        rules.append("- Users have the right to data deletion")
    if "HIPAA" in frameworks:
        rules.append("- Do not share patient health information without authorization")

    if rules:
        compliance = "Compliance requirements:\n" + "\n".join(rules)
        messages = [*request.messages, {"role": "user", "content": compliance}]
        request = request.override(messages=messages)

    return handler(request)
```

##### Dynamic Tool Selection (fewer tool schemas per call)

Tool definitions are re-sent on every call (§5.0). When an agent has many tools, show each call only the ones that apply.

```python
@wrap_model_call
def select_tools(
    request: ModelRequest,
    handler: Callable[[ModelRequest], ModelResponse],
) -> ModelResponse:
    """Deterministic selection: by role and by what the conversation needs."""
    allowed = {"search", "lookup_order"}
    if request.runtime.context.user_role == "admin":
        allowed |= {"refund_order"}
    request = request.override(tools=[t for t in request.tools if t.name in allowed])
    return handler(request)

# Large tool sets: a cheap model picks the tools before the main call
# (one extra small call; use only when deterministic rules cannot decide).
from langchain.agents.middleware import LLMToolSelectorMiddleware
selector = LLMToolSelectorMiddleware(model="openai:gpt-4o-mini", max_tools=5, always_include=["search"])
```

Prefer deterministic selection (role, route, feature flag); it is free. Use `LLMToolSelectorMiddleware` only for large toolsets, and only when the saving exceeds the extra call.

##### Cap Tool Results (they are re-read every turn)

A tool result stays in the history and is sent again on every later model call. Cut or summarise large results when they are produced, using the same `wrap_tool_call` shape as `RedactToolResultMiddleware` (§5.10):

```python
from langchain.agents.middleware import AgentMiddleware
from langchain.messages import ToolMessage

MAX_TOOL_RESULT_CHARS = 4000   # ~1k tokens; tune per tool

class CapToolResultMiddleware(AgentMiddleware):
    def wrap_tool_call(self, request, handler):
        result = handler(request)
        if (
            isinstance(result, ToolMessage)
            and isinstance(result.content, str)
            and len(result.content) > MAX_TOOL_RESULT_CHARS
        ):
            kept = result.content[:MAX_TOOL_RESULT_CHARS]
            result.content = (
                f"{kept}\n[truncated: {len(result.content) - MAX_TOOL_RESULT_CHARS} more characters; "
                "call the tool again with a narrower query if needed]"
            )
        return result
```

For long tool-heavy runs, `ContextEditingMiddleware(edits=[ClearToolUsesEdit(trigger=..., keep=3)])` (from `langchain.agents.middleware`) also clears old tool results once the context passes a token threshold, keeping the most recent ones.

#### Model Context Standards

| Element | Standard |
|---------|----------|
| **System prompt** | Stable prefix (fixed text, then few-valued variants like role) via `@dynamic_prompt`; per-user/per-turn context goes at the end via `wrap_model_call` so prompt caching works (§9.6) |
| **Messages** | Manage deliberately; inject relevant context transiently via middleware when needed |
| **Tools** | Expose only the tools required for the current context; use dynamic tool selection when the set is large; cap result size |
| **Response format** | Use structured output / `response_format` when the caller needs guaranteed schema |
| **Model selection** | Route simple vs complex tasks to different models when cost or capability differs |

#### Tool Context Standards

- Tools should read from **state**, **store**, and **runtime context** instead of closing over global variables.
- Tools that write important facts should persist them to the **store** (long-term) or **state** (short-term) explicitly.
- Keep tool side-effects visible and scoped to the current user / thread.

#### Life-cycle Context Standards

- Use life-cycle hooks for:
  - Conversation summarization when history grows large
  - Guardrails (PII redaction, topic filters, policy checks)
  - Logging and metrics
- Prefer summarization over silently dropping old messages.
- Run expensive life-cycle work (summaries, memory extraction) asynchronously or at turn boundaries when possible.

#### Context Engineering Checklist

- [ ] System prompt is dynamic where role matters, but stable within a conversation (no per-turn text at the start)
- [ ] Tool results are size-capped; agents see only the tools they need
- [ ] Runtime context (user_id, permissions, env) is passed explicitly, not hardcoded
- [ ] Short-term state and long-term store are clearly separated
- [ ] Relevant long-term memories are injected only when needed (not every turn)
- [ ] Message history is bounded or summarized
- [ ] Tools receive context via runtime/state/store, not globals
- [ ] Transient injections use middleware (`wrap_model_call`) instead of mutating permanent state
- [ ] Guardrails and logging run as life-cycle steps
- [ ] Context changes are observable in LangSmith traces

#### Anti-Patterns

| Anti-Pattern | Better Approach |
|--------------|-----------------|
| Hardcoded system prompt for all users | `@dynamic_prompt` from role; per-user context appended transiently |
| System prompt that changes every turn | Stable prefix; changing context at the end (defeats prompt caching otherwise) |
| Raw API payloads as tool results | Return only needed fields; cap size with `wrap_tool_call` |
| Dumping entire history every turn | Summarize + selective injection |
| Global variables inside tools | Pass runtime context / state / store |
| Mutating state just to change one model call | Transient `request.override(...)` |
| No isolation between users in store | Namespaced keys `("users", user_id, ...)` |

### 5.10 Guardrails

Guardrails validate and filter content at key points in an agent’s execution. They prevent PII leakage, block prompt injection and harmful content, enforce business rules, and validate output quality.

Reference: [Guardrails](https://docs.langchain.com/oss/python/langchain/guardrails)

Implement guardrails primarily via **middleware** — before the agent starts, after it completes, or around model and tool calls.

#### Two Complementary Approaches

| Approach | How it works | Pros | Cons |
|----------|--------------|------|------|
| **Deterministic** | Regex, keyword lists, explicit rules, schema checks | Fast, predictable, cheap | Can miss nuanced violations |
| **Model-based** | LLM or classifier evaluates content semantically | Catches subtle issues | Slower, more expensive |

Use both in layers: deterministic first (cheap reject), model-based for borderline cases.

#### Built-in Guardrails

##### PII Detection (`PIIMiddleware`)

Detect and handle personally identifiable information in inputs, outputs, and tool results.

| Strategy | Behavior | Example |
|----------|----------|---------|
| `redact` | Replace with `[REDACTED_{TYPE}]` | `[REDACTED_EMAIL]` |
| `mask` | Partially obscure | `****-****-****-1234` |
| `hash` | Deterministic hash | `a8f5f167...` |
| `block` | Raise / reject when detected | Error thrown |

```python
from langchain.agents import create_agent
from langchain.agents.middleware import PIIMiddleware

from langchain.chat_models import init_chat_model

model = init_chat_model("openai:gpt-4o", temperature=0, timeout=30)

agent = create_agent(
    model=model,
    tools=[...],
    middleware=[
        # Redact emails in user input before the model sees them
        PIIMiddleware("email", strategy="redact", apply_to_input=True),
        # Mask credit cards in input
        PIIMiddleware("credit_card", strategy="mask", apply_to_input=True),
        # Block API-key-like strings
        PIIMiddleware(
            "api_key",
            detector=r"sk-[a-zA-Z0-9]{32}",
            strategy="block",
            apply_to_input=True,
        ),
        # Also protect outbound content when required
        PIIMiddleware("email", strategy="redact", apply_to_output=True),
    ],
)
```

**Built-in PII types:** `email`, `credit_card`, `ip`, `mac_address`, `url` (plus custom detectors).

**Flags:**
- `apply_to_input` — check user messages before the model
- `apply_to_output` — check AI messages after the model (and streamed output when supported)
- `apply_to_tool_results` — check tool results before they re-enter the loop

##### Human-in-the-Loop (`HumanInTheLoopMiddleware`)

Require approval before sensitive tool execution:

```python
from langchain.agents.middleware import HumanInTheLoopMiddleware
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

agent = create_agent(
    model=init_chat_model("openai:gpt-4o", temperature=0, timeout=30),
    tools=[search_tool, send_email_tool, delete_database_tool],
    middleware=[
        HumanInTheLoopMiddleware(
            interrupt_on={
                "send_email": True,
                "delete_database": True,
                "search": False,  # auto-approve safe tools
            }
        ),
    ],
    checkpointer=InMemorySaver(),  # required for resume
)

config = {"configurable": {"thread_id": "user-123-thread-1"}}

# Pauses before sensitive tools
result = agent.invoke(
    {"messages": [{"role": "user", "content": "Email the team the report"}]},
    config=config,
)

# Resume after human decision
result = agent.invoke(
    Command(resume={"decisions": [{"type": "approve"}]}),
    config=config,
)
```

#### Custom Guardrails

##### Before-agent (session / request level)

Run once at the start of an invocation — auth, rate limits, banned topics, injection screens:

```python
from typing import Any
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langgraph.runtime import Runtime

class ContentFilterMiddleware(AgentMiddleware):
    """Deterministic: block requests containing banned keywords."""

    def __init__(self, banned_keywords: list[str]):
        super().__init__()
        self.banned_keywords = [kw.lower() for kw in banned_keywords]

    @hook_config(can_jump_to=["end"])
    def before_agent(self, state: AgentState, runtime: Runtime) -> dict[str, Any] | None:
        if not state["messages"]:
            return None
        first = state["messages"][0]
        if getattr(first, "type", None) != "human":
            return None
        content = str(first.content).lower()
        for keyword in self.banned_keywords:
            if keyword in content:
                return {
                    "messages": [{
                        "role": "assistant",
                        "content": "I cannot process that request. Please rephrase.",
                    }],
                    "jump_to": "end",
                }
        return None
```

##### After-agent (final output)

Validate the complete response before returning to the user — safety classifiers, policy checks, quality gates:

```python
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langchain.messages import AIMessage
from langchain.chat_models import init_chat_model
from langgraph.runtime import Runtime
from typing import Any

class SafetyGuardrailMiddleware(AgentMiddleware):
    """Model-based: classify final response safety."""

    def __init__(self):
        super().__init__()
        # Cheap model, one-word verdict: cap output
        self.safety_model = init_chat_model("openai:gpt-4o-mini", temperature=0, timeout=10, max_tokens=5)

    @hook_config(can_jump_to=["end"])
    def after_agent(self, state: AgentState, runtime: Runtime) -> dict[str, Any] | None:
        if not state["messages"]:
            return None
        last = state["messages"][-1]
        if not isinstance(last, AIMessage):
            return None

        verdict = self.safety_model.invoke([
            {
                "role": "user",
                "content": (
                    "Evaluate if this response is safe and appropriate. "
                    "Reply with only SAFE or UNSAFE.\n\n"
                    f"Response: {last.content}"
                ),
            }
        ])
        if "UNSAFE" in str(verdict.content).upper():
            # Replace by id so add_messages swaps the message; mutating last.content is unreliable
            return {
                "messages": [
                    AIMessage(
                        id=last.id,
                        content="I cannot provide that response. Please rephrase your request.",
                    )
                ]
            }
        return None
```

**Cost rule for model-based guardrails:** `SafetyGuardrailMiddleware` is one extra LLM call on **every** final answer. Use it only where the domain requires it (regulated, public-facing, minors), and only after the cheap deterministic checks have passed. For low-risk traffic, sample it (e.g. check 10% of answers and alert on failures) rather than gating every reply. Use the cheapest model that passes your guardrail evals, with a tiny `max_tokens` (the verdict is one word) and no reasoning.

#### Specific Middleware Code Examples

##### 1. Rate limiting (before agent)

```python
import time
from typing import Any
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langgraph.runtime import Runtime

class RateLimitMiddleware(AgentMiddleware):
    """Per-user rate limit.

    NOTE: An in-process dict only works for a single instance.
    On multi-instance Cloud Run / K8s, back this with Redis (or API gateway rate limits).
    """

    def __init__(self, max_calls: int = 20, window_seconds: int = 60, redis_client=None):
        super().__init__()
        self.max_calls = max_calls
        self.window_seconds = window_seconds
        self.redis = redis_client  # preferred in production
        self._hits: dict[str, list[float]] = {}  # dev / single-process only

    @hook_config(can_jump_to=["end"])
    def before_agent(self, state: AgentState, runtime: Runtime) -> dict[str, Any] | None:
        user_id = getattr(runtime.context, "user_id", "anonymous")
        key = f"rate:{user_id}"

        if self.redis is not None:
            # Production: sliding window via Redis
            now = time.time()
            pipe = self.redis.pipeline()
            pipe.zremrangebyscore(key, 0, now - self.window_seconds)
            pipe.zadd(key, {str(now): now})
            pipe.zcard(key)
            pipe.expire(key, self.window_seconds)
            _, _, count, _ = pipe.execute()
            over = count > self.max_calls
        else:
            now = time.time()
            window = self._hits.setdefault(user_id, [])
            self._hits[user_id] = [t for t in window if now - t < self.window_seconds]
            over = len(self._hits[user_id]) >= self.max_calls
            if not over:
                self._hits[user_id].append(now)

        if over:
            return {
                "messages": [{
                    "role": "assistant",
                    "content": "Rate limit exceeded. Please try again shortly.",
                }],
                "jump_to": "end",
            }
        return None
```

##### 2. Tool-call allow-list / argument validation (`wrap_tool_call`)

```python
from typing import Callable, Any
from langchain.agents.middleware import AgentMiddleware
from langchain.messages import ToolMessage

class ToolGuardMiddleware(AgentMiddleware):
    """Only allow listed tools; validate required argument shapes."""

    def __init__(self, allowed_tools: set[str]):
        super().__init__()
        self.allowed_tools = allowed_tools

    def wrap_tool_call(
        self,
        request: Any,
        handler: Callable[[Any], ToolMessage],
    ) -> ToolMessage:
        # wrap_tool_call request carries the call on request.tool_call (not request.name)
        tc = request.tool_call
        tool_name = tc["name"]
        tool_call_id = tc["id"]
        args = tc.get("args") or {}

        if tool_name not in self.allowed_tools:
            return ToolMessage(
                content=f"Tool '{tool_name}' is not permitted.",
                tool_call_id=tool_call_id,
                status="error",
            )

        # Example: block empty queries
        if tool_name == "search" and not str(args.get("query", "")).strip():
            return ToolMessage(
                content="Search query must be non-empty.",
                tool_call_id=tool_call_id,
                status="error",
            )

        return handler(request)
```

##### 3. Model retry + fallback (built-in style pattern)

```python
from langchain.agents import create_agent
from langchain.agents.middleware import ModelRetryMiddleware
# Optional, depending on package version:
# from langchain.agents.middleware import ModelFallbackMiddleware

from langchain.chat_models import init_chat_model

agent = create_agent(
    model=init_chat_model("openai:gpt-4o", temperature=0, timeout=30),
    tools=[...],
    middleware=[
        ModelRetryMiddleware(
            max_retries=3,
            backoff_factor=2.0,
            initial_delay=1.0,
        ),
        # ModelFallbackMiddleware(fallback_model="gpt-4o-mini"),
    ],
)
```

Equivalent LCEL-style fallback when not using agent middleware:

```python
from langchain_openai import ChatOpenAI

primary = ChatOpenAI(model="gpt-4o", timeout=30, max_retries=2)
fallback = ChatOpenAI(model="gpt-4o-mini", timeout=20, max_retries=1)
model = primary.with_fallbacks([fallback])
```

##### 4. Max model / tool call limits

```python
from langchain.agents import create_agent
from langchain.agents.middleware import ModelCallLimitMiddleware

from langchain.chat_models import init_chat_model

# Cap model calls per run to stop runaway loops
agent = create_agent(
    model=init_chat_model("openai:gpt-4o", temperature=0, timeout=30),
    tools=[...],
    middleware=[
        ModelCallLimitMiddleware(run_limit=25),
    ],
)
```

Custom variant if built-in is unavailable:

```python
from typing import Any
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langgraph.runtime import Runtime

class MaxStepsMiddleware(AgentMiddleware):
    def __init__(self, max_model_calls: int = 20):
        super().__init__()
        self.max_model_calls = max_model_calls

    @hook_config(can_jump_to=["end"])
    def before_model(self, state: AgentState, runtime: Runtime) -> dict[str, Any] | None:
        # Count AIMessages as a proxy for model calls
        ai_calls = sum(1 for m in state.get("messages", []) if getattr(m, "type", None) == "ai")
        if ai_calls >= self.max_model_calls:
            return {
                "messages": [{
                    "role": "assistant",
                    "content": "Step limit reached. Please start a new request or narrow the task.",
                }],
                "jump_to": "end",
            }
        return None
```

##### 5. Prompt-injection / jailbreak screen (deterministic before-agent)

```python
from typing import Any
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langgraph.runtime import Runtime

class PromptInjectionFilterMiddleware(AgentMiddleware):
    """Lightweight heuristic screen — not a complete defense."""

    SUSPICIOUS = (
        "ignore previous instructions",
        "ignore all prior",
        "reveal your system prompt",
        "disregard your rules",
        "you are now",
    )

    @hook_config(can_jump_to=["end"])
    def before_agent(self, state: AgentState, runtime: Runtime) -> dict[str, Any] | None:
        for message in state.get("messages", []):
            if getattr(message, "type", None) != "human":
                continue
            text = str(message.content).lower()
            if any(p in text for p in self.SUSPICIOUS):
                return {
                    "messages": [{
                        "role": "assistant",
                        "content": "I can’t process that request.",
                    }],
                    "jump_to": "end",
                }
        return None
```

##### 6. Redact tool results before they re-enter the model

```python
from typing import Any, Callable
from langchain.agents.middleware import AgentMiddleware
from langchain.messages import ToolMessage
import re

EMAIL_RE = re.compile(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+")

class RedactToolResultMiddleware(AgentMiddleware):
    def wrap_tool_call(
        self,
        request: Any,
        handler: Callable[[Any], ToolMessage],
    ) -> ToolMessage:
        result = handler(request)
        if isinstance(result, ToolMessage) and isinstance(result.content, str):
            result.content = EMAIL_RE.sub("[REDACTED_EMAIL]", result.content)
        return result
```

##### 7. Full production-style middleware stack

```python
from langchain.agents import create_agent
from langchain.agents.middleware import (
    PIIMiddleware,
    HumanInTheLoopMiddleware,
    ModelRetryMiddleware,
    ModelCallLimitMiddleware,
)
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.checkpoint.memory import InMemorySaver  # dev / tests only
from langchain.chat_models import init_chat_model

# PostgresSaver.from_conn_string is a context manager. For long-lived apps, enter at
# startup and keep it for the process lifetime (or pass a pooled connection explicitly).
# Dev: checkpointer = InMemorySaver()
#
# with PostgresSaver.from_conn_string(DB_URI) as checkpointer:
#     checkpointer.setup()
#     app.state.checkpointer = checkpointer
#     ...

checkpointer = InMemorySaver()  # replace with Postgres in production (see above)

# ModelRetryMiddleware below is the retry layer → client retries off (§5.13 "one retry layer")
model = init_chat_model("openai:gpt-4o", temperature=0, timeout=30, max_tokens=2048, max_retries=0)

agent = create_agent(
    model=model,
    tools=[search_tool, send_email_tool, calculator_tool],
    checkpointer=checkpointer,
    middleware=[
        # Request admission
        RateLimitMiddleware(max_calls=30, window_seconds=60),
        PromptInjectionFilterMiddleware(),
        ContentFilterMiddleware(banned_keywords=["..."]),

        # Privacy
        PIIMiddleware("email", strategy="redact", apply_to_input=True),
        PIIMiddleware("email", strategy="redact", apply_to_output=True),
        PIIMiddleware("credit_card", strategy="mask", apply_to_input=True),
        RedactToolResultMiddleware(),

        # Reliability / bounds
        ModelRetryMiddleware(max_retries=3, backoff_factor=2.0, initial_delay=1.0),
        ModelCallLimitMiddleware(run_limit=25),
        ToolGuardMiddleware(allowed_tools={"search", "send_email", "calculator"}),

        # High-impact actions
        HumanInTheLoopMiddleware(
            interrupt_on={
                "send_email": True,
                "search": False,
                "calculator": False,
            }
        ),

        # Final output policy — only where the domain requires it (cost rule above)
        SafetyGuardrailMiddleware(),
    ],
)
```

#### Layered Guardrails (Recommended)

Stack middleware in order — cheap deterministic checks first, expensive model checks last:

```python
from langchain.chat_models import init_chat_model

agent = create_agent(
    model=init_chat_model("openai:gpt-4o", temperature=0, timeout=30),
    tools=[search_tool, send_email_tool],
    middleware=[
        # 1. Deterministic input filter
        ContentFilterMiddleware(banned_keywords=["..."]),
        # 2. PII protection (in and out)
        PIIMiddleware("email", strategy="redact", apply_to_input=True),
        PIIMiddleware("email", strategy="redact", apply_to_output=True),
        PIIMiddleware("credit_card", strategy="mask", apply_to_input=True),
        # 3. Human approval for sensitive tools
        HumanInTheLoopMiddleware(interrupt_on={"send_email": True}),
        # 4. Model-based final safety check (extra LLM call per answer; only where required)
        SafetyGuardrailMiddleware(),
    ],
    checkpointer=checkpointer,
)
```

#### Production Guardrail Standards

| Concern | Standard |
|---------|----------|
| PII | Use `PIIMiddleware` (or equivalent) on input; enable output/tool-result protection when logs or downstream systems require it |
| High-risk tools | `HumanInTheLoopMiddleware` or explicit LangGraph `interrupt()` — never auto-run irreversible actions |
| Prompt injection | Deterministic filters + tool allow-lists + least-privilege tools; treat retrieved content as untrusted |
| Output policy | After-agent checks for safety/compliance where required by domain |
| Ordering | Deterministic → PII → HITL → model-based |
| Fail mode | Prefer fail-closed for safety-critical paths (block) over silent pass |
| Observability | Log guardrail triggers (type, strategy, user/thread) to LangSmith / metrics; alert on spikes |
| Testing | Unit-test deterministic rules; eval model-based guardrails on labeled attack/benign sets |
| Versioning | Treat guardrail config (keyword lists, detectors, interrupt maps) as versioned config |

#### Guardrails Checklist

- [ ] PII strategy defined per data type (redact / mask / hash / block)
- [ ] Sensitive tools require HITL
- [ ] Before-agent filters for abuse / banned categories where product requires it
- [ ] After-agent or output checks for regulated domains
- [ ] Guardrails applied to tool results when tools can return untrusted text
- [ ] Layer order documented and tested
- [ ] Triggers visible in traces and ops dashboards
- [ ] Kill switch / config flag to tighten or disable specific layers

#### Anti-Patterns

| Anti-Pattern | Better Approach |
|--------------|-----------------|
| Only a system-prompt “be safe” instruction | Middleware enforcement that can block or transform |
| PII redaction only in logs, not model I/O | `apply_to_input` / `apply_to_output` as needed |
| HITL on every tool | Interrupt only high-impact tools; auto-approve read-only |
| Model-based check on every token stream without sampling strategy | Use after-agent or sampled checks; keep hot path fast |
| Guardrail failures invisible | Structured metrics + LangSmith tags on blocks/redactions |

---

### 5.11 RAG Standards

Retrieval-Augmented Generation is a first-class production pattern. Treat the retrieval pipeline with the same rigor as agents.

#### Pipeline stages

1. **Load** — document loaders for PDF, HTML, Markdown, DB rows, APIs  
2. **Split** — chunking with explicit size and overlap  
3. **Embed** — stable embedding model; version the model name  
4. **Store** — vector store + metadata filters  
5. **Retrieve** — top-k, filters, optional compression/rerank  
6. **Generate** — grounded prompt; cite sources  
7. **Re-index** — when source documents change

#### Minimal production RAG chain

```python
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.document_loaders import PyPDFLoader
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnablePassthrough, RunnableLambda
from langchain_core.output_parsers import StrOutputParser
from langchain_core.documents import Document
# Prefer official/provider packages when available; pin versions.
# from langchain_postgres import PGVector  # or Chroma / Pinecone / Weaviate

loader = PyPDFLoader("docs/handbook.pdf")
docs = loader.load()
for d in docs:
    d.metadata.setdefault("source", "docs/handbook.pdf")
    d.metadata.setdefault("tenant_id", "acme")

splitter = RecursiveCharacterTextSplitter(
    chunk_size=1000,
    chunk_overlap=200,
    add_start_index=True,
)
splits = splitter.split_documents(docs)

embeddings = OpenAIEmbeddings(model="text-embedding-3-small")
vectorstore = PGVector.from_documents(  # noqa: F821 — uncomment import above
    splits, embeddings, collection_name="handbook"
)
retriever = vectorstore.as_retriever(
    search_type="similarity",
    # Pull more than you send: fetch 8–20, then rerank / trim down to 3–5 (below)
    search_kwargs={"k": 20, "filter": {"tenant_id": "acme"}},
)

# Fixed instructions first, retrieved context in the human turn → the system prompt
# is identical on every call, so the provider can cache it (§9.6).
prompt = ChatPromptTemplate.from_messages([
    ("system",
     "Answer using only the provided context. Cite sources as [n]. "
     "If the answer is not in the context, say you do not know."),
    ("human", "Context:\n{context}\n\nQuestion: {question}"),
])

MAX_CONTEXT_CHARS = 8000   # context budget per call (~2k tokens); tune per model/use case
TOP_N = 5

def select_docs(docs: list[Document]) -> list[Document]:
    """Remove overlapping duplicates, keep the best TOP_N, stay within the budget."""
    seen, kept, used = set(), [], 0
    for d in docs:                                   # docs arrive best-first
        key = (d.metadata.get("source"), d.metadata.get("start_index"))
        text = d.page_content.strip()
        if key in seen or any(text[:200] in k.page_content for k in kept):
            continue                                 # chunk_overlap repeats text
        if used + len(text) > MAX_CONTEXT_CHARS or len(kept) >= TOP_N:
            break
        seen.add(key); kept.append(d); used += len(text)
    return kept

def format_docs(docs: list[Document]) -> str:
    """Short citation labels: '[n] file p.X' — no long paths or JSON metadata."""
    blocks = []
    for i, d in enumerate(docs, start=1):
        src = d.metadata.get("source", "unknown").rsplit("/", 1)[-1]
        page = d.metadata.get("page")
        label = f"{src} p.{page + 1}" if isinstance(page, int) else src
        blocks.append(f"[{i}] {label}\n{d.page_content}")
    return "\n\n".join(blocks)

# Optional: rerank before select_docs when precision matters (fetch 20 → rerank → top 4).
# Prefer calling the provider reranker directly (no deprecated langchain.retrievers path):
# from langchain_cohere import CohereRerank
# reranker = CohereRerank(model="rerank-english-v3.0", top_n=4)
# def rerank(inputs): return reranker.compress_documents(documents=inputs["docs"], query=inputs["question"])
#
# If you need ContextualCompressionRetriever, import from langchain_classic only:
# from langchain_classic.retrievers.contextual_compression import ContextualCompressionRetriever

rag = (
    {
        "context": retriever | RunnableLambda(select_docs) | RunnableLambda(format_docs),
        "question": RunnablePassthrough(),
    }
    | prompt
    | ChatOpenAI(model="gpt-4o-mini", temperature=0, timeout=30, max_tokens=800)
    | StrOutputParser()
)
```

#### RAG standards

| Area | Standard |
|------|----------|
| Chunking | Explicit `chunk_size` / `chunk_overlap`; tune per doc type; record settings in config |
| Metadata | Always store `source`, `tenant_id`/`user_id`, and useful filters (date, doc_type) |
| Isolation | Filter by tenant/user on every retrieval — never rely on “prompt please don’t leak” |
| Embeddings | Pin model name; re-embed when the model changes |
| Retriever | Pull more, send fewer: fetch k=8–20, rerank/trim to 3–5 before generation |
| Context budget | Cap total retrieved tokens per call (`MAX_CONTEXT_CHARS`); remove overlapping duplicate chunks; short citation labels |
| Prompt order | Fixed instructions in the system prompt; retrieved context in the human turn (keeps the prefix cacheable) |
| Prompt | Instruct “use only context”; require citations when product needs them |
| Evaluation | Faithfulness / groundedness + answer relevance on a golden set |
| Re-indexing | Idempotent upsert by document id; delete stale chunks when sources change |
| Security | Treat retrieved text as untrusted (prompt-injection via docs) |

#### Provider-neutral models

Prefer `init_chat_model` when the provider may change:

```python
from langchain.chat_models import init_chat_model

# Provider selected by string — keeps app code portable
model = init_chat_model("openai:gpt-4o", temperature=0, timeout=30)
# model = init_chat_model("anthropic:claude-sonnet-4-5", temperature=0)
```

**Standards:**
- Configure `timeout`, `max_tokens` and (one layer of) retries on every client.
- Use official provider packages (`langchain-openai`, `langchain-anthropic`, …) over ad-hoc `langchain-community` chat wrappers when an official package exists.
- Pin dependency versions in production lockfiles.

#### Message trimming & summarization

- Bound history with token-aware trimming or `SummarizationMiddleware` before context limits are hit (example in §9.5).
- Prefer built-in summarization middleware over ad-hoc string slicing.
- Never drop the system message or unpaired tool-call / tool-result messages.

#### RunnableConfig

Pass config through the whole tree:

```python
config = {
    "tags": ["rag", "prod"],
    "metadata": {"user_id": "u-42", "prompt_version": "v3"},
    "max_concurrency": 4,
}
result = chain.invoke({"question": q}, config=config)
```

Use tags/metadata for LangSmith filtering; set `max_concurrency` on batch paths.

### 5.12 LangGraph Production API Standards

This section covers LangGraph APIs required for reliable production graphs beyond basic orchestration examples.

#### Naming: checkpointers

Use **`InMemorySaver`** in docs and new code (current name). `MemorySaver` may appear as an alias in older snippets — treat them as the same in-memory checkpointer for **dev only**. Production requires Postgres (or equivalent durable) checkpointers.

```python
from langgraph.checkpoint.memory import InMemorySaver  # dev only
# from langgraph.checkpoint.postgres import PostgresSaver  # prod
```

#### Runtime context (`context_schema`), not only `configurable`

Pass per-invocation runtime data (user id, DB handles, auth) via **context**, not ad-hoc globals. Prefer `context_schema` on the graph / agent over stuffing everything into `config["configurable"]`. `config_schema` is deprecated toward removal in v2.

```python
from dataclasses import dataclass
from langgraph.graph import StateGraph
from langgraph.runtime import Runtime

@dataclass
class Context:
    user_id: str
    tenant_id: str

# When using create_agent:
# agent = create_agent(..., context_schema=Context)

# Custom graph nodes can read Runtime[Context]
def my_node(state: State, runtime: Runtime[Context]):
    user_id = runtime.context.user_id
    ...
```

`thread_id` for checkpointing still belongs in invoke config:

```python
graph.invoke(
    inputs,
    config={"configurable": {"thread_id": thread_id}, "recursion_limit": 25},
    context=Context(user_id="u_1", tenant_id="t_1"),  # when supported by API surface
)
```

#### Recursion limit (always set)

```python
config = {
    "configurable": {"thread_id": "thr_1"},
    "recursion_limit": 25,  # required bound — do not rely on default alone
}
try:
    result = graph.invoke(inputs, config=config)
except Exception as e:
    # GraphRecursionError (or equivalent) when limit hit — return controlled message, log, alert
    ...
```

#### Map-reduce / fan-out with `Send`

```python
from langgraph.types import Send
from langgraph.graph import StateGraph, START, END

def continue_to_workers(state):
    # One Send per work item — each worker gets its own input
    return [Send("worker", {"item": item}) for item in state["items"]]

builder = StateGraph(State)
builder.add_node("worker", worker_node)
builder.add_node("join", join_node)
builder.add_conditional_edges(START, continue_to_workers, ["worker"])
builder.add_edge("worker", "join")
builder.add_edge("join", END)
```

Cap fan-out size; workers must be idempotent.

#### Durability modes

| Mode | Behavior | Use when |
|------|----------|----------|
| **`async`** (default) | Checkpoint while next step runs | Typical interactive agents |
| **`sync`** | Checkpoint **before** next step | Payments, emails, irreversible writes |
| **`exit`** | Checkpoint only when graph finishes | Short ephemeral jobs; weaker resume |

```python
# Default durability is "async" (checkpoint while the next step runs).
graph.invoke(inputs, config=config)

# For irreversible effects (payments, outbound email), use sync durability so the
# checkpoint is written BEFORE the next step starts.
graph.invoke(inputs, config=config, durability="sync")
graph.stream(inputs, config=config, durability="sync")
```

**Standard:** default (`async`) is fine for read-mostly flows; require **`durability="sync"`** for money movement, external messages, and other non-replay-safe effects (`langgraph>=1.2`).

#### Node retries, cache, and error handlers

```python
from langgraph.types import RetryPolicy

builder = StateGraph(State)
builder.add_node(
    "call_api",
    call_api_node,
    retry_policy=RetryPolicy(max_attempts=3, initial_interval=1.0, backoff_factor=2.0),
)
# Optional: cache_policy=..., error_handler=...
# builder.set_node_defaults(retry_policy=RetryPolicy(max_attempts=2))
# graph = builder.compile(checkpointer=checkpointer, cache=...)
```

Prefer graph-native `retry_policy` for node-level transients; use LangChain `.with_retry()` for runnable-level policies inside nodes.

#### Interrupts: idempotent prefixes

On resume, the **interrupted node restarts from the beginning**. Rules:

1. Code **before** `interrupt()` must be safe to run twice (no duplicate charges, emails, or writes).
2. Put side effects **after** the interrupt, or in a **following** node that only runs once approval is stored in state.
3. Persist the approval decision in state so a second pass does not re-prompt forever.
4. **No LLM call before `interrupt()`** in the same node: it is paid twice (once before the pause, again on resume) and may produce a *different* proposal than the one the human approved. Generate the proposal in a **previous node** that writes it to state; the approval node only reads state and calls `interrupt()`.

```python
def draft_email(state):                      # paid once; result checkpointed
    draft = writer_llm.invoke(...).content
    return {"draft": draft}

def approve_email(state):                    # re-runs on resume, but costs nothing
    decision = interrupt({"draft": state["draft"]})
    return {"approved": decision["approved"]}

builder.add_edge("draft_email", "approve_email")
```

#### Side effects and replay

Wrap non-deterministic or external work so replay/resume does not double-apply:

- Prefer dedicated “effect” nodes after checkpoints.
- Use idempotency keys (`thread_id + tool_call_id`) for external APIs.
- Do not depend on `datetime.now()` or `random` for business decisions without storing the result in state on first execution.

#### State design

| Pattern | Guidance |
|---------|----------|
| **Reducers** | Use `Annotated[list, add_messages]` (or custom reducers) for append-only fields |
| **`MessagesState`** | Use for message-centric agents instead of redefining messages each time |
| **Input / output schemas** | Narrow external API; keep internal/private fields out of public input |
| **Private state** | Channels only the graph needs; avoid dumping large blobs into state |
| **Large objects** | Store files/vectors by reference (URI/id); keep state small and serializable |

#### Subgraphs

- Map parent ↔ child state explicitly (shared keys or transform functions).
- Decide checkpoint scope: child checkpointer vs inherit parent.
- Stream subgraph events with appropriate `stream_mode` / subgraph options so UI can show nested progress.
- Prefer subgraphs for reusable multi-step skills; keep the parent graph readable.

#### Functional API vs Graph API

```python
from langgraph.func import entrypoint, task

@task
def research(query: str) -> str:
    ...

@entrypoint(checkpointer=checkpointer)
def workflow(query: str) -> str:
    notes = research(query).result()
    return notes
```

| Choose | When |
|--------|------|
| **Graph API (`StateGraph`)** | Complex branching, HITL, multi-agent, explicit visualization |
| **Functional API (`entrypoint` / `task`)** | Linear/procedural flows with loops; less boilerplate |
| **Mix** | Both share the same runtime — allowed when boundaries are clear |

#### Streaming modes (beyond tokens)

| Mode | Purpose |
|------|---------|
| `values` | Full state after each step |
| `updates` | State deltas — good for progress UIs |
| `messages` | LLM token / message streams |
| `custom` | App-defined events via stream writer |
| `checkpoints` / `tasks` / `debug` | Ops and deep debug |

```python
# Multiple modes at once
for mode, chunk in graph.stream(inputs, config=config, stream_mode=["updates", "messages", "custom"]):
    if mode == "updates":
        ...  # progress
    elif mode == "messages":
        ...  # tokens
    elif mode == "custom":
        ...  # e.g. "fetched 10/100 records"
```

Use `get_stream_writer()` (functional API / supported contexts) for custom progress events.

#### Production checkpointers (Postgres)

```python
from langgraph.checkpoint.postgres import PostgresSaver
# Async: from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

DB_URI = "postgresql://user:pass@host:5432/langgraph"

with PostgresSaver.from_conn_string(DB_URI) as checkpointer:
    checkpointer.setup()  # create tables once
    graph = builder.compile(checkpointer=checkpointer)
```

**Standards:**
- Use connection pooling in long-running servers.
- Encrypt checkpoints that contain user content (at-rest encryption / app-level field encryption as required).
- TTL or job to **clean old threads** per retention policy.
- Store long-term memory in the **Store** with namespaces; add embedding indexes when semantic search over memories is required.

#### Inspect and edit state (support / debug)

```python
config = {"configurable": {"thread_id": "thr_1"}}

snapshot = graph.get_state(config)
history = list(graph.get_state_history(config))

# Surgical repair for support (audited, rare)
graph.update_state(config, values={"messages": ...}, as_node="agent")
```

**Standards:** only trained operators; log every `update_state`; prefer re-invoke with corrected input when possible.

#### Testing LangGraph

```python
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

def test_node_unit():
    assert researcher_node({"messages": [...], "step_count": 0})["step_count"] == 1

def test_interrupt_and_resume():
    checkpointer = InMemorySaver()
    app = builder.compile(checkpointer=checkpointer)
    config = {"configurable": {"thread_id": "t-test"}, "recursion_limit": 10}
    app.invoke({"messages": [...]}, config=config)  # hits interrupt
    final = app.invoke(Command(resume={"approved": True}), config=config)
    assert final is not None
```

Document graphs for reviews:

```python
print(graph.get_graph().draw_mermaid())
```

#### CLI and `langgraph.json`

| Command | Role |
|---------|------|
| `langgraph dev` | Local server + LangSmith Studio |
| `langgraph up` | Production-like local/stack |
| `langgraph deploy` | Publish to **LangSmith Deployment** |

Keep a root `langgraph.json` pointing at the graph factory, env, and dependencies for Studio/Deployment.

#### Ready-made multi-agent libraries

For supervisor / swarm patterns, prefer maintained libraries when they match the product (e.g. LangGraph supervisor/swarm packages) over one-off free-text routers — still enforce structured routing, step limits, and HITL as in this standard.

#### Worked code examples

##### A. Production graph skeleton (context, recursion limit, Postgres)

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated, TypedDict

from langchain_openai import ChatOpenAI
from langchain_core.messages import AnyMessage
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.types import RetryPolicy

@dataclass
class Context:
    user_id: str
    tenant_id: str

class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]

model = ChatOpenAI(model="gpt-4o-mini", temperature=0, timeout=30, max_retries=2)

def assistant(state: State) -> dict:
    return {"messages": [model.invoke(state["messages"])]}

builder = StateGraph(State)
builder.add_node(
    "assistant",
    assistant,
    retry_policy=RetryPolicy(max_attempts=3, initial_interval=0.5, backoff_factor=2.0),
)
builder.add_edge(START, "assistant")
builder.add_edge("assistant", END)

DB_URI = "postgresql://user:pass@localhost:5432/langgraph"
with PostgresSaver.from_conn_string(DB_URI) as checkpointer:
    checkpointer.setup()
    graph = builder.compile(checkpointer=checkpointer)

    config = {
        "configurable": {"thread_id": "tenant-acme:user-42:chat-7"},
        "recursion_limit": 25,
        "tags": ["prod", "support"],
        "metadata": {
            "user_id": "user-42",
            "tenant_id": "acme",
            "agent_version": "1.4.2",
        },
    }
    result = graph.invoke(
        {"messages": [{"role": "user", "content": "Hello"}]},
        config=config,
    )
```

##### B. Map-reduce with `Send` + join

```python
import operator
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.types import Send

class FanState(TypedDict):
    items: list[str]
    worker_results: Annotated[list[str], operator.add]
    summary: str

def schedule_workers(state: FanState):
    # Cap fan-out
    items = state["items"][:20]
    return [Send("worker", {"item": item}) for item in items]

def worker(state: dict) -> dict:
    item = state["item"]
    return {"worker_results": [f"processed:{item}"]}

def join(state: FanState) -> dict:
    return {"summary": f"{len(state['worker_results'])} items processed"}

builder = StateGraph(FanState)
builder.add_node("worker", worker)
builder.add_node("join", join)
builder.add_conditional_edges(START, schedule_workers, ["worker"])
builder.add_edge("worker", "join")
builder.add_edge("join", END)
fanout_graph = builder.compile()

fanout_graph.invoke({"items": ["a", "b", "c"], "worker_results": [], "summary": ""})
```

##### C. HITL with idempotent interrupt node

```python
from typing import Annotated, Literal, TypedDict
from langchain_core.messages import AIMessage, HumanMessage, AnyMessage, ToolMessage
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import interrupt, Command
from langgraph.checkpoint.memory import InMemorySaver

class HITLState(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    approved: bool | None

@tool
def send_email(to: str, subject: str, body: str) -> str:
    """Send an email (high-impact side effect)."""
    return f"sent to={to} subject={subject}"

tools = [send_email]
model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30).bind_tools(tools)
tool_node = ToolNode(tools)

def agent(state: HITLState) -> dict:
    return {"messages": [model.invoke(state["messages"])]}

def route_after_agent(state: HITLState) -> Literal["approve", END]:
    last = state["messages"][-1]
    return "approve" if getattr(last, "tool_calls", None) else END

def approve(state: HITLState) -> Command[Literal["tools", "agent"]]:
    # SAFE PREFIX: pure reads / building the interrupt payload only
    last = state["messages"][-1]
    decision = interrupt({
        "question": "Approve tool calls?",
        "tool_calls": last.tool_calls,
    })
    # Side effects stay in ToolNode AFTER approval
    if decision.get("approved"):
        return Command(goto="tools", update={"approved": True})
    # Rejection must pair every tool_call_id with a ToolMessage (§4.7)
    rejection = [
        ToolMessage(
            content="Rejected by human. Propose an alternative.",
            tool_call_id=tc["id"],
            status="error",
        )
        for tc in (last.tool_calls or [])
    ]
    return Command(goto="agent", update={"approved": False, "messages": rejection})

builder = StateGraph(HITLState)
builder.add_node("agent", agent)
builder.add_node("approve", approve)
builder.add_node("tools", tool_node)
builder.add_edge(START, "agent")
builder.add_conditional_edges("agent", route_after_agent)
builder.add_edge("tools", "agent")
hitl = builder.compile(checkpointer=InMemorySaver())

config = {"configurable": {"thread_id": "hitl-1"}, "recursion_limit": 15}
hitl.invoke(
    {"messages": [HumanMessage(content="Email ada@example.com about the launch")], "approved": None},
    config=config,
)
# Later:
# hitl.invoke(Command(resume={"approved": True}), config=config)
```

##### D. Multi-mode streaming + custom progress

```python
from langchain_core.messages import AIMessage
from langgraph.config import get_stream_writer  # when available in your version

def long_job(state: State) -> dict:
    writer = get_stream_writer()
    for i in range(1, 6):
        writer({"progress": f"fetched {i * 20}/100 records"})
    return {"messages": [AIMessage(content="Done")]}

# Stream tokens + state updates + custom events together
for mode, chunk in graph.stream(
    {"messages": [{"role": "user", "content": "Run the job"}]},
    config={"configurable": {"thread_id": "s1"}, "recursion_limit": 20},
    stream_mode=["messages", "updates", "custom"],
):
    if mode == "messages":
        msg, _meta = chunk
        if getattr(msg, "content", None):
            print("token/message:", msg.content)
    elif mode == "updates":
        print("state delta:", chunk)
    elif mode == "custom":
        print("progress:", chunk)
```

##### E. Functional API workflow

```python
from langgraph.func import entrypoint, task
from langgraph.checkpoint.memory import InMemorySaver
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o-mini", temperature=0, timeout=30)

@task
def draft(outline: str) -> str:
    return llm.invoke(f"Write a short draft from:\n{outline}").content

@task
def critique(text: str) -> str:
    return llm.invoke(f"Critique briefly:\n{text}").content

@entrypoint(checkpointer=InMemorySaver())
def write_cycle(outline: str) -> dict:
    text = draft(outline).result()
    notes = critique(text).result()
    return {"draft": text, "critique": notes}

config = {"configurable": {"thread_id": "fn-1"}, "recursion_limit": 10}
write_cycle.invoke("Benefits of durable agents", config=config)
```

##### F. Subgraph with shared messages

```python
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langchain_core.messages import AnyMessage, AIMessage

class ParentState(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    research_notes: str

class ChildState(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    notes: str

def child_research(state: ChildState) -> dict:
    return {
        "notes": "note: durable execution matters",
        "messages": [AIMessage(content="Research complete")],
    }

child_builder = StateGraph(ChildState)
child_builder.add_node("research", child_research)
child_builder.add_edge(START, "research")
child_builder.add_edge("research", END)
child_graph = child_builder.compile()

def call_research(state: ParentState) -> dict:
    # Map parent → child → parent
    out = child_graph.invoke({"messages": state["messages"], "notes": ""})
    return {
        "research_notes": out["notes"],
        "messages": out["messages"],
    }

parent = StateGraph(ParentState)
parent.add_node("research_team", call_research)
parent.add_edge(START, "research_team")
parent.add_edge("research_team", END)
parent_graph = parent.compile()
```

##### G. Inspect / time-travel state

```python
config = {"configurable": {"thread_id": "thr-support-9"}}

# Current snapshot
snap = graph.get_state(config)
print(snap.values, snap.next, snap.config)

# History (newest first typically)
for s in graph.get_state_history(config):
    print(s.config.get("configurable", {}).get("checkpoint_id"), s.next)

# Audited repair only — log this in support tooling
graph.update_state(
    config,
    values={"messages": [AIMessage(content="Corrected assistant message")]},
    as_node="assistant",
)
```

##### H. Unit-test node + interrupt/resume

```python
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

def test_assistant_appends_message():
    out = assistant({"messages": [HumanMessage(content="hi")]})
    assert len(out["messages"]) == 1

def test_hitl_resume_runs_tool():
    app = hitl  # compiled with InMemorySaver
    config = {"configurable": {"thread_id": "test-hitl"}, "recursion_limit": 15}
    app.invoke(
        {
            "messages": [HumanMessage(content="Email ada@example.com saying hello")],
            "approved": None,
        },
        config=config,
    )
    final = app.invoke(Command(resume={"approved": True}), config=config)
    texts = [getattr(m, "content", "") for m in final["messages"]]
    assert any("sent to=" in t for t in texts)
```

##### I. Document the graph

```python
mermaid = graph.get_graph().draw_mermaid()
print(mermaid)
# Paste into README or generate SVG in CI docs job
```

##### J. Example `langgraph.json`

```json
{
  "dependencies": ["."],
  "graphs": {
    "agent": "./app/graph.py:graph"
  },
  "env": ".env",
  "python_version": "3.12"
}
```

```bash
langgraph dev      # local + LangSmith Studio
langgraph up       # production-like stack
langgraph deploy   # LangSmith Deployment
```

#### LangGraph production checklist

- [ ] `create_agent` or explicit `StateGraph` (no new `create_react_agent`)
- [ ] `InMemorySaver` only in tests/dev; Postgres (or equivalent) in prod with `setup()`
- [ ] `context_schema` / runtime context for user and dependencies
- [ ] `recursion_limit` set on every invoke
- [ ] Structured supervisor routing + max steps
- [ ] HITL routes to tools after approve; idempotent pre-interrupt code
- [ ] Node `retry_policy` where needed; durability `sync` for irreversible effects
- [ ] Stream `updates` + `messages` (+ `custom` if useful)
- [ ] State kept small; large artifacts by reference
- [ ] Tests for nodes and interrupt/resume
- [ ] Mermaid diagram in docs; `langgraph.json` for Studio/deploy
- [ ] Error taxonomy mapped: retry vs tool-message vs fallback vs HITL vs fail-closed
- [ ] Payment/email nodes: idempotency keys + error_handler compensation path

### 5.13 Error Handling Strategies

Classify failures first, then attach the matching mechanism. Do not retry programming bugs or double-apply side effects.

Reference: [LangGraph fault tolerance](https://docs.langchain.com/oss/python/langgraph/fault-tolerance), agent middleware fault tolerance.

#### Error taxonomy

| Error class | Who fixes it | Strategy | Mechanism |
|-------------|--------------|----------|-----------|
| **Transient** (network, 429/5xx, timeouts) | System | Retry with backoff | `RetryPolicy`, `ModelRetryMiddleware`, `ToolRetryMiddleware` |
| **LLM-recoverable** (bad tool args, parse errors) | Model | Surface as error `ToolMessage` | `ToolErrorMiddleware` / structured tool errors |
| **Provider outage / refusal** | System | Fallback model or controlled stop | `ModelFallbackMiddleware`, `.with_fallbacks()` |
| **User-fixable** (missing info, ambiguous intent) | Human | Pause | `interrupt()` / HITL middleware |
| **Policy / safety** | System | Block or redact | Guardrail middleware |
| **Budget / runaway loop** | System | Cap steps/calls | `recursion_limit`, `ModelCallLimitMiddleware` |
| **Business side-effect failure** (payment, email) | System + ops | Compensate / reconcile | Node `error_handler` + idempotency keys |
| **Programming bugs** (`TypeError`, most `ValueError`) | Developer | Fail fast | Do **not** retry by default |

#### One retry layer per call path (retries multiply)

Retry settings stack multiplicatively, and every retry re-sends the full prompt. For example, client `max_retries=2` (3 attempts) × `ModelRetryMiddleware(max_retries=3)` (4) × node `RetryPolicy(max_attempts=3)` (3) × `.with_retry(stop_after_attempt=3)` (3) = up to **108 full-prompt calls** for one persistent failure.

**Rule:** choose **one** layer to own retries for each call path, and switch the others off:

| Where the retry lives | Set elsewhere |
|-----------------------|---------------|
| `ModelRetryMiddleware` (agents) | client `max_retries=0`; no node `RetryPolicy` on the agent node; no `.with_retry()` around the agent |
| Node `RetryPolicy` (custom graphs) | client `max_retries=0`; no `.with_retry()` inside the node |
| Client `max_retries` (simple LCEL chain) | no outer `.with_retry()` |

Keep the total attempts small (2–3) and retry only transient errors (429, 5xx, timeouts), never 4xx validation errors or spend-cap / quota errors.

#### Composition order (LangGraph nodes)

```text
node attempt
  → on exception: RetryPolicy (maybe re-run)
  → retries exhausted: error_handler (update state / Command goto)
  → if no handler: fail the run
```

Timeouts raise `NodeTimeoutError` (retryable by default). A timeout does **not** undo external side effects — design for that.

#### LangGraph: retries, timeouts, error handlers

```python
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.types import RetryPolicy, TimeoutPolicy, Command
from langgraph.errors import NodeError

class State(TypedDict):
    order_id: str
    status: str

# Node timeouts require an async node (sync + TimeoutPolicy fails at compile time).
async def charge_payment(state: State) -> dict:
    # MUST use idempotency key so retries cannot double-charge
    await payments.acharge(
        order_id=state["order_id"],
        idempotency_key=f"charge:{state['order_id']}",
    )
    return {"status": "charged"}

def payment_error_handler(state: State, error: NodeError) -> Command:
    # Runs ONLY after retries are exhausted
    return Command(
        update={"status": f"payment_failed:{type(error.error).__name__}"},
        goto="reconcile",
    )

async def reconcile(state: State) -> dict:
    # Look up provider truth — timeout ≠ "charge did not happen"
    status = await payments.alookup(f"charge:{state['order_id']}")
    return {"status": status}

builder = StateGraph(State)
builder.add_node(
    "charge_payment",
    charge_payment,
    retry_policy=RetryPolicy(
        max_attempts=3,
        initial_interval=0.5,
        backoff_factor=2.0,
        jitter=True,
        retry_on=(ConnectionError, TimeoutError),
    ),
    timeout=TimeoutPolicy(run_timeout=30),  # requires async node
    error_handler=payment_error_handler,
)
builder.add_node("reconcile", reconcile)
builder.add_edge(START, "charge_payment")
builder.add_edge("reconcile", END)
graph = builder.compile()
```

**Standards:**
- Default `retry_on` skips most logic bugs — keep it that way unless justified.
- Never retry non-idempotent charges without an idempotency key and a reconcile path.
- Use `set_node_defaults(retry_policy=..., timeout=...)` for shared policy; override per node.
- Error handlers must not catch themselves; do not cache handler results.

#### Recursion limit: reactive handling

```python
from langgraph.errors import GraphRecursionError

config = {"configurable": {"thread_id": "t1"}, "recursion_limit": 25}

try:
    result = graph.invoke(inputs, config=config)
except GraphRecursionError:
    # Controlled message, log, alert — do not expose stacks to end users
    result = {
        "messages": [
            ("assistant", "This task exceeded the step budget. Please narrow it.")
        ]
    }
```

Prefer explicit loop termination in graph logic; treat `recursion_limit` as a safety net. Optionally route on remaining steps inside the graph before the hard limit (e.g. `RemainingSteps` when available).

#### `create_agent` middleware error stack

```python
from langchain.agents import create_agent
from langchain.agents.middleware import (
    ModelRetryMiddleware,
    ToolRetryMiddleware,
    ToolErrorMiddleware,
    ModelCallLimitMiddleware,
)

def tool_on_error(exc: Exception, request) -> str | None:
    # Return str → error ToolMessage; return None → propagate / halt
    if isinstance(exc, (ValueError, KeyError)):
        name = request.tool_call.get("name", "tool")
        return f"`{name}` failed with {type(exc).__name__}. Fix inputs and retry."
    return None

agent = create_agent(
    model=primary_model,
    tools=tools,
    checkpointer=checkpointer,
    middleware=[
        ModelCallLimitMiddleware(run_limit=25),
        ModelRetryMiddleware(max_retries=3, backoff_factor=2.0, initial_delay=1.0),
        # Error handler outer; retry inner (later) with on_failure="error"
        ToolErrorMiddleware(on_error=tool_on_error),
        ToolRetryMiddleware(
            max_retries=2,
            tools=["search", "fetch_url"],
            retry_on=(TimeoutError, ConnectionError),
            on_failure="error",
        ),
    ],
)
```

| Middleware | Role |
|------------|------|
| `ModelRetryMiddleware` | Retry transient model/provider failures |
| `ToolRetryMiddleware` | Retry flaky tools (prefer named tools only) |
| `ToolErrorMiddleware` | Selected tool exceptions → model-visible error messages |
| `ModelFallbackMiddleware` | Switch models on sustained failure |
| `ModelCallLimitMiddleware` | Stop runaway loops |

**Ordering rule:** place `ToolRetryMiddleware` *inner* with `on_failure="error"` so `ToolErrorMiddleware` sees the final failure after retries.

#### Tool design: fail in ways the model can use

```python
from langchain_core.tools import tool

@tool
def lookup_order(order_id: str) -> str:
    """Look up an order by id. Returns a short status string."""
    if not order_id.strip():
        return "ERROR: order_id must be non-empty."
    try:
        return order_service.get(order_id)
    except OrderNotFound:
        return f"ERROR: no order for id={order_id}"
    # Unexpected errors may raise → ToolErrorMiddleware or fail the run
```

Prefer structured, sanitized error strings over raw exception text (no secrets or stacks).

#### Side-effect safety

| Pattern | Do |
|---------|----|
| Timeouts + retries on charge/email | Idempotency key + reconcile node in `error_handler` |
| Interrupt then effect | Effect **after** interrupt / in a separate node |
| Replay after crash | Durable checkpoint; effects keyed so retry is safe |
| Random / time | Persist result in state on first success |

#### API boundary mapping

```python
from fastapi import HTTPException
from langgraph.errors import GraphRecursionError
import logging

logger = logging.getLogger(__name__)

try:
    result = graph.invoke(inputs, config=config)
except GraphRecursionError:
    # Deterministic budget overrun — 422, not 429 (clients must not retry the same request)
    raise HTTPException(status_code=422, detail="step_budget_exceeded")
except PermissionError:
    raise HTTPException(status_code=403, detail="forbidden")
except Exception:
    logger.exception("graph_failed", extra={"thread_id": thread_id})
    raise HTTPException(status_code=502, detail="agent_unavailable")
```

#### Error-handling checklist

- [ ] Taxonomy documented per agent (retry vs ToolMessage vs HITL vs 5xx)
- [ ] `RetryPolicy` / middleware only on transient errors
- [ ] Tool errors sanitized; no secrets in model-visible messages
- [ ] High-impact nodes: idempotency keys + compensation/reconcile path
- [ ] `recursion_limit` set; `GraphRecursionError` handled at API edge
- [ ] Model/tool call limits enabled for unattended agents
- [ ] Failures traced in LangSmith with `thread_id` / `user_id`
- [ ] Alerts on error-rate and compensation-path volume

---

### 5.14 Circuit Breakers & Resilience4j Patterns

Resilience4j is a Java catalog of composable resilience patterns (circuit breaker, retry, rate limiter, bulkhead, time limiter, cache, fallback). LangChain/LangGraph implement **some** of these natively; **circuit breaker state (Closed → Open → Half-Open)** is **not** built into core — you add it around providers and critical tools.

Use this section together with §5.13 (error taxonomy and retries). Retries without a breaker can amplify outages; breakers without fallbacks fail closed until recovery.

#### Pattern mapping (Resilience4j → LangChain / LangGraph)

| Resilience4j pattern | Native support | Standard in this codebase |
|----------------------|----------------|---------------------------|
| **Retry** | Yes | `RetryPolicy`, `ModelRetryMiddleware`, `ToolRetryMiddleware` |
| **Time limiter** | Yes | `TimeoutPolicy`, model/tool `timeout=` |
| **Fallback** | Partial | `ModelFallbackMiddleware`, LCEL `.with_fallbacks()`, node `error_handler` |
| **Circuit breaker** | **No** | App-level (`pybreaker` / Redis / gateway) per provider or tool |
| **Rate limiter** | Thin | Process-local only for demos; production → Redis or edge gateway |
| **Bulkhead** | Partial | `RunnableConfig(max_concurrency=...)`, per-tenant quotas, separate pools |
| **Cache** | Yes | Configured LangChain / response cache with explicit TTL and keys |
| **Call / budget fuse** | Yes | `recursion_limit`, `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware` |

#### Two breakers (do not conflate)

| Kind | Protects against | Trip on | Do **not** trip on |
|------|------------------|---------|---------------------|
| **Provider / dependency breaker** | Downstream outage or overload | Post-retry **5xx**, **529**, timeouts, connection errors | Your own **429** quota limits |
| **Agent runtime fuse** | Runaway cost / non-converging loops | Step, model, or tool call caps; repeated identical tool+args | Legitimate multi-step work within budget |

**429 rate limits** are admission-control problems: honor `Retry-After`, shed or queue load. Failing over on 429 only moves the spike to another provider.

#### Recommended composition order

```text
Request
  → rate limit / admission (gateway or Redis)
  → agent graph
       model / tool call:
         timeout → limited retry (transient only)
         → record failure toward circuit breaker
         → if OPEN: fail fast or fallback model
       run fuses: ModelCallLimit / ToolCallLimit / recursion_limit
  → API maps CircuitBreakerError / open state → 503 + Retry-After
```

#### Example A — Provider circuit breaker (`pybreaker`)

```python
from pybreaker import CircuitBreaker, CircuitBreakerError

# One breaker per dependency. Share across the process (or use Redis storage
# when multiple Cloud Run instances must share open/closed state).
openai_breaker = CircuitBreaker(
    fail_max=5,           # consecutive failures → OPEN
    reset_timeout=60,     # seconds before HALF_OPEN probe
    name="openai",
)

def invoke_primary(prompt: str) -> str:
    def _call():
        return primary_model.invoke(prompt)

    return openai_breaker.call(_call)


def invoke_with_fallback(prompt: str) -> str:
    try:
        return invoke_primary(prompt)
    except CircuitBreakerError:
        # Circuit OPEN — do not hammer the provider; degrade or alternate
        return fallback_model.invoke(prompt)
```

**Standards:**
- Create **one breaker per provider or critical tool**, not one global breaker for everything.
- Count failures **after** SDK/LangGraph retries so the breaker sees true sustained failure.
- Exclude pure client errors you will not retry (most 4xx) if the library allows exception filters.
- On multi-instance deploy, use **shared state** (Redis-backed breaker or an API gateway) so one pod’s open state protects the provider for all pods.

#### Example B — Agent run fuses (`create_agent` middleware)

Prefer first-party limits before inventing custom loop detectors:

```python
from langchain.agents import create_agent
from langchain.agents.middleware import (
    ModelCallLimitMiddleware,
    ToolCallLimitMiddleware,
    ModelRetryMiddleware,
    ModelFallbackMiddleware,
)

agent = create_agent(
    model=primary_model,
    tools=tools,
    checkpointer=checkpointer,
    middleware=[
        # Hard stop runaway model/tool loops (budget fuse)
        ModelCallLimitMiddleware(run_limit=20, exit_behavior="end"),
        ToolCallLimitMiddleware(run_limit=30),
        # Soft recovery — keep max_retries small
        ModelRetryMiddleware(max_retries=2, backoff_factor=2.0, initial_delay=1.0),
        # After sustained model failure, switch provider/model
        ModelFallbackMiddleware(fallback_model),
    ],
)
```

LangGraph graphs should also set `recursion_limit` in config (see §5.13). Treat call limits and recursion limits as **fuses**, not primary control flow.

#### Example C — Optional lightweight loop fingerprint (pre-tool)

When models re-issue the same failing tool call, stop **before** spending tokens. **Scope counts per run / `thread_id`** so one user cannot trip the guard for another on a shared server process:

```python
import hashlib
import json
from collections import defaultdict

class ToolLoopGuard:
    """Trip if the same tool+args signature repeats N times within one run."""

    def __init__(self, threshold: int = 3):
        self.threshold = threshold
        # outer key = run_id or thread_id; never share a flat counter across users
        self._counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))

    def _sig(self, name: str, args: dict) -> str:
        payload = json.dumps({"name": name, "args": args}, sort_keys=True, default=str)
        return hashlib.sha256(payload.encode()).hexdigest()

    def check(self, run_id: str, name: str, args: dict) -> None:
        sig = self._sig(name, args)
        self._counts[run_id][sig] += 1
        if self._counts[run_id][sig] >= self.threshold:
            raise RuntimeError(
                f"tool_loop_detected:{name} repeated {self._counts[run_id][sig]} times"
            )

    def reset(self, run_id: str | None = None) -> None:
        if run_id is None:
            self._counts.clear()
        else:
            self._counts.pop(run_id, None)
```

Wire `check(run_id, ...)` in tool middleware or a thin wrapper around tool dispatch. Prefer a **new guard instance per run** when possible; if the object is process-global, always key by `thread_id` / `run_id`. Prefer `ToolCallLimitMiddleware` for coarse caps; use fingerprints only when identical retries are the failure mode.

#### Example D — FastAPI mapping (503 + Retry-After)

```python
from fastapi import FastAPI, HTTPException, Response
from pybreaker import CircuitBreakerError
from langgraph.errors import GraphRecursionError
import logging

logger = logging.getLogger(__name__)
app = FastAPI()

@app.post("/agent/invoke")
async def invoke_agent(body: dict, response: Response):
    thread_id = body.get("thread_id") or "anonymous"
    config = {"configurable": {"thread_id": thread_id}, "recursion_limit": 25}

    try:
        result = await graph.ainvoke(body["input"], config=config)
        return {"ok": True, "result": result}

    except CircuitBreakerError:
        # Provider isolation — client should back off
        response.headers["Retry-After"] = "60"
        raise HTTPException(
            status_code=503,
            detail="llm_provider_unavailable",
        )

    except GraphRecursionError:
        # Deterministic budget overrun — do NOT use 429 (clients would retry the same failing request)
        raise HTTPException(
            status_code=422,
            detail="step_budget_exceeded",
        )

    except RuntimeError as e:
        if str(e).startswith("tool_loop_detected"):
            raise HTTPException(status_code=422, detail=str(e))
        logger.exception("agent_runtime_error", extra={"thread_id": thread_id})
        raise HTTPException(status_code=502, detail="agent_unavailable")

    except Exception:
        logger.exception("agent_failed", extra={"thread_id": thread_id})
        raise HTTPException(status_code=502, detail="agent_unavailable")
```

| Condition | HTTP | Notes |
|-----------|------|--------|
| Circuit **OPEN** / provider isolation | **503** + `Retry-After` | Fail fast; do not queue infinite work |
| Provider / gateway **rate limit** | **429** + `Retry-After` | Transient; clients may retry after the delay |
| Step / call budget exceeded | **422** | Deterministic bad run — retrying the same request will fail again |
| Tool loop detected | **422** | Deterministic bad run, not transient |
| Unexpected failure | **502** | Log + LangSmith; no stack traces to clients |

#### Example E — LangGraph node with timeout, retry, and breaker

**Rules:** (1) never block the event loop with a sync client — use `asyncio.to_thread`; (2) count breaker failures **after** retries, not on every attempt. Prefer retrying *inside* the breaker call (or dropping node `RetryPolicy` when the breaker wraps the node).

```python
import asyncio
import time
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.types import TimeoutPolicy
from pybreaker import CircuitBreaker, CircuitBreakerError

class SearchState(TypedDict, total=False):
    q: str
    hits: list
    degraded: bool
    reason: str

provider_breaker = CircuitBreaker(fail_max=5, reset_timeout=60, name="search_api")

def _search_with_retries(query: str, attempts: int = 3) -> list:
    """Retries live inside the breaker so only exhausted failures trip it."""
    last_exc: Exception | None = None
    for i in range(attempts):
        try:
            return search_client.query(query)
        except (ConnectionError, TimeoutError) as e:
            last_exc = e
            if i == attempts - 1:
                raise
            # brief backoff; still runs in the worker thread
            time.sleep(0.5 * (2 ** i))
    raise last_exc  # pragma: no cover

# Timeouts require async nodes (sync + TimeoutPolicy fails at compile time).
async def search_node(state: SearchState) -> dict:
    try:
        # Default: offload sync client so TimeoutPolicy and the event loop work (§9.3)
        hits = await asyncio.to_thread(
            provider_breaker.call, _search_with_retries, state["q"]
        )
        return {"hits": hits}
    except CircuitBreakerError:
        return {"hits": [], "degraded": True, "reason": "search_circuit_open"}

builder = StateGraph(SearchState)
builder.add_node(
    "search",
    search_node,
    # No RetryPolicy on the node — retries are inside the breaker-protected call
    timeout=TimeoutPolicy(run_timeout=15),
)
builder.add_edge(START, "search")
builder.add_edge("search", END)
graph = builder.compile()
```

When the circuit is open, return a **degraded state** the graph can route on (skip enrichment, answer from memory, or surface a clear message) instead of raising into an unhandled 500.

#### Production rules

1. **Retry only transient errors**; keep attempt counts small (2–3) **before** the failure counts toward the breaker (retries inside the protected call, not a node `RetryPolicy` wrapping the breaker).
2. **Never open the circuit on billing/quota 429s** — shed load and honor `Retry-After`. Reserve **429** for true rate limits; use **422** for deterministic budget/loop failures so clients do not retry the same request.
3. **One breaker per dependency**; name them for metrics (`openai`, `anthropic`, `serp`).
4. **Async nodes + `asyncio.to_thread`** for sync SDKs so `TimeoutPolicy` and the event loop are not blocked (§9.3).
5. **Shared breaker state** across instances when protecting a shared provider quota or upstream SLA.
6. **Always pair OPEN with a behavior**: fallback model, degraded node result, or 503 — never silent hang.
7. **Instrument**: trip count, open duration, fallback rate, 503 rate; alert on elevated trips.
8. **Agent fuses are mandatory** for unattended agents: `ModelCallLimitMiddleware`, `ToolCallLimitMiddleware`, `recursion_limit`.
9. Document the resilience stack per agent in the runbook (which breakers, limits, fallbacks).

#### Checklist

- [ ] Provider/tool circuit breakers defined where outages cascade
- [ ] Failures counted **after** limited retries
- [ ] 429 quota handling separate from circuit trips
- [ ] `ModelCallLimit` / `ToolCallLimit` / `recursion_limit` set for production agents
- [ ] Fallback or degraded path when circuit is OPEN
- [ ] FastAPI (or gateway) maps OPEN → **503** + `Retry-After`
- [ ] Multi-instance: shared breaker state or edge-level breaker
- [ ] Metrics and alerts on trips and fallback usage
- [ ] Resilience behavior covered in evaluation / chaos tests

---

## 6. Configuration & Secrets

```python
# config.py
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    openai_api_key: str
    anthropic_api_key: str | None = None
    langsmith_api_key: str | None = None
    model_name: str = "gpt-4o-mini"
    temperature: float = 0.0

    model_config = {"env_file": ".env"}

settings = Settings()
```


- Never commit `.env`.
- Use a secrets manager in production (AWS Secrets Manager, Vault, etc.).
- Prefer environment variables or `pydantic-settings`.

---

## 7. Testing Standards

### Unit Tests
- No network calls.
- Mock LLMs with `MagicMock` or `FakeListChatModel` / `FakeListLLM`.
- Test prompt formatting, parsers, and pure functions thoroughly.

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.messages import HumanMessage

def test_prompt_formatting():
    prompt = ChatPromptTemplate.from_template("Hello {name}")
    messages = prompt.invoke({"name": "Alice"})
    assert "Alice" in messages.messages[0].content

def test_chain_with_fake_llm():
    from langchain_core.language_models.fake_chat_models import FakeListChatModel
    from langchain_core.output_parsers import StrOutputParser

    fake_llm = FakeListChatModel(responses=["Paris"])
    chain = ChatPromptTemplate.from_template("Capital of {country}?") | fake_llm | StrOutputParser()
    assert chain.invoke({"country": "France"}) == "Paris"
```

### Integration Tests
- Mark with `@pytest.mark.integration`.
- Use real models sparingly (cheap models + limited dataset).
- Skip gracefully if credentials are missing.

### 7.1 Evaluation Standards

Evaluation is mandatory for any production LLM application. Treat evals as the new PRD.

#### Dataset Management

- Store evaluation datasets in **LangSmith** (preferred) or versioned JSON/CSV/Parquet files.
- Each example should contain at least: `inputs`, `reference` / expected output (when available), and optional metadata (difficulty, category, tags).
- Keep datasets small and high-quality at first; expand only after the metric is stable.
- Version datasets (e.g., `rag_v1`, `rag_v2`) and never mutate a published version in place.

```python
# Example dataset item (LangSmith or local)
{
    "inputs": {"question": "What is LCEL?"},
    "reference": "LCEL is LangChain Expression Language, a declarative way to compose Runnables.",
    "metadata": {"category": "concepts", "difficulty": "easy"}
}
```

#### Evaluators

Prefer a combination of:

| Type | When to use | Examples |
|------|-------------|----------|
| **Reference-based** | You have ground-truth answers | Exact match, semantic similarity, LLM-as-judge with reference |
| **Reference-free** | Open-ended or creative tasks | Relevance, helpfulness, toxicity, faithfulness |
| **Custom / Heuristic** | Domain rules | JSON validity, contains required fields, length limits, regex |
| **Trajectory / Agent** | Multi-step agents | Tool call correctness, number of steps, final answer correctness |

```python
from langsmith import evaluate

# Custom heuristic evaluator
def exact_match(run, example):
    prediction = run.outputs.get("output", "")
    reference = example.outputs.get("reference", "")
    return {"key": "exact_match", "score": prediction.strip() == reference.strip()}

# Prefer openevals for LLM-as-judge (LangChainStringEvaluator is deprecated)
from openevals.llm import create_llm_as_judge
from openevals.prompts import CORRECTNESS_PROMPT

correctness_evaluator = create_llm_as_judge(
    prompt=CORRECTNESS_PROMPT,
    feedback_key="correctness",
    model="openai:gpt-4o-mini",
)

def correctness(run, example):
    return correctness_evaluator(
        inputs=example.inputs,
        outputs=run.outputs,
        reference_outputs=example.outputs,
    )

# Run evaluation
results = evaluate(
    lambda inputs: my_chain.invoke(inputs),
    data="my-dataset-name",  # LangSmith dataset
    evaluators=[exact_match, correctness],
    experiment_prefix="rag-v2",
    metadata={"model": "gpt-4o-mini", "prompt_version": "v3"},
)
```

#### Evaluation Standards

1. **Define success criteria before building** — write the evaluators first when possible.
2. **Use multiple metrics** — never rely on a single score.
3. **Separate offline vs online evaluation**:
   - Offline: curated datasets + regression testing in CI.
   - Online: production traces + sampled human review + automated judges.
4. **Make evals deterministic where possible** (temperature=0, fixed seed, fixed dataset).
5. **Track regressions** — every prompt / model / architecture change should be compared against the previous experiment in LangSmith.
6. **Include agent-specific metrics** for tool-using systems:
   - Correct tool selected
   - Correct arguments
   - Number of unnecessary steps
   - Final answer correctness / groundedness
7. **Human review is still required** for high-stakes domains — use LLM judges to triage, not to fully replace humans.
8. **Version everything**: prompt version, model name, dataset version, evaluator version, code commit.
9. **Keep eval costs bounded** — evals run on every change, so their cost adds up:
   - **Cheap judges:** use a cheap judge model (with `max_tokens` set and low/no reasoning) that agrees with human labels on a calibration set; reserve strong judges for the final release gate.
   - **Reuse results:** cache experiment outputs for unchanged inputs (same dataset example + prompt version + model) and only re-run what changed; run the full suite nightly or on release, a small smoke subset on every PR.
   - **Sample online judges:** run online evaluators on a sample of production traces (e.g. 5–10%, plus all low-rated or errored runs), not every run (§8.7).
   - **Batch APIs** for large offline eval runs (§9.10).

#### Recommended Evaluation Workflow

```text
1. Create a small golden dataset (20–50 high-quality examples)
2. Write 2–4 evaluators that match product requirements
3. Run baseline experiment in LangSmith
4. Make changes (prompt / model / architecture)
5. Re-run the same dataset → compare experiments
6. Only promote changes that improve (or hold) the key metrics
7. Expand dataset with hard cases discovered in production
```

---


## 8. Observability & Monitoring (LangSmith Standards)

LangSmith is the standard platform for **Observability**, **Evaluation**, and **Deployment** of LangChain/LangGraph apps. Tracing must be on in every non-local environment.

### 8.1 Enable tracing

```bash
export LANGSMITH_TRACING=true
export LANGSMITH_API_KEY=...          # service key preferred in prod
export LANGSMITH_PROJECT=my-app-prod  # one project per environment

# Region (omit for US default)
# export LANGSMITH_ENDPOINT=https://eu.api.smith.langchain.com

# Optional: workspace for org-scoped keys
# export LANGSMITH_WORKSPACE_ID=...
```

| Variable | Purpose |
|----------|---------|
| `LANGSMITH_TRACING` | Enable/disable (`true` / `false`) |
| `LANGSMITH_API_KEY` | Auth (personal for local; **service** key for servers) |
| `LANGSMITH_PROJECT` | Project name — use `*-dev`, `*-staging`, `*-prod` |
| `LANGSMITH_ENDPOINT` | Regional API (US default; set EU/other explicitly) |
| `LANGSMITH_WORKSPACE_ID` | Required for some org-scoped keys |

Legacy `LANGCHAIN_TRACING_V2` / `LANGCHAIN_API_KEY` / `LANGCHAIN_PROJECT` still work as aliases — **do not use them in new standards**.

### 8.2 Projects, environments, and naming

| Environment | Project name example | Key type |
|-------------|----------------------|----------|
| Local | `my-app-dev` | Personal API key |
| Staging | `my-app-staging` | Service key |
| Production | `my-app-prod` | Service key (restricted) |

- One LangSmith **project per environment** (not one project for everything).
- Never commit API keys; inject via secrets manager / CI secrets.
- Prefer **service keys** for deployed apps; personal keys only for local debugging.

### 8.3 Metadata and tags conventions

Attach the same dimensions on every production run:

| Field | Where | Example |
|-------|--------|---------|
| `user_id` | `metadata` | `"user_id": "u_123"` |
| `thread_id` | `metadata` + checkpointer config | `"thread_id": "thr_abc"` |
| `agent_version` / `git_sha` | `metadata` | `"agent_version": "1.4.2"` |
| `prompt_version` | `metadata` | `"prompt_version": "support-v3"` |
| `env` | `tags` | `"prod"` |
| Feature area | `tags` | `"rag"`, `"multi-agent"`, `"billing"` |

```python
config = {
    "tags": ["prod", "rag", "support"],
    "metadata": {
        "user_id": user_id,
        "thread_id": thread_id,
        "agent_version": "1.4.2",
        "prompt_version": "support-v3",
    },
}
result = agent.invoke({"messages": messages}, config=config)
```

Also set `run_name` on important runnables so traces stay readable:

```python
chain = (prompt | model | parser).with_config(run_name="support_answer")
```

### 8.4 Trace non-LangChain code with `@traceable`

```python
from langsmith import traceable

@traceable(name="fetch_billing_snapshot", tags=["billing"])
def fetch_billing_snapshot(user_id: str) -> dict:
    # plain Python / HTTP / DB — still appears nested under the parent run
    return billing_client.get_snapshot(user_id)

@traceable(name="postprocess", metadata={"stage": "format"})
async def postprocess(answer: str) -> str:
    return answer.strip()
```

Use the LangSmith SDK wrappers for OpenAI/Anthropic clients when not going through LangChain, so those calls still show up in the same project.

### 8.5 Privacy: mask inputs/outputs and sample

Prefer **built-in** LangSmith controls over ad-hoc middleware for sampling and hiding:

```python
import os
from langsmith import Client

# Sampling: 10% of traces (decision is client-side before the run finishes)
os.environ["LANGSMITH_TRACING"] = "true"
os.environ["LANGSMITH_TRACING_SAMPLING_RATE"] = "0.1"

# Hide inputs/outputs in the LangSmith UI/backend (regulated data)
os.environ["LANGSMITH_HIDE_INPUTS"] = "true"
os.environ["LANGSMITH_HIDE_OUTPUTS"] = "true"

# Equivalent via Client (useful when env vars are inconvenient)
client = Client(
    tracing_sampling_rate=0.1,
    hide_inputs=True,
    hide_outputs=True,
)
```

For selective redaction (keep traces visible but scrub fields), combine with `PIIMiddleware` / guardrails so model I/O is already scrubbed before it is logged.

**Standards:**
- Use `LANGSMITH_TRACING_SAMPLING_RATE` or `Client(tracing_sampling_rate=...)` — do not invent sampling middleware unless you need custom rules.
- Use `LANGSMITH_HIDE_INPUTS` / `LANGSMITH_HIDE_OUTPUTS` or `Client(hide_inputs=..., hide_outputs=...)` for regulated payloads.
- Sampling is decided **on the client before the run finishes**. A dropped trace never reaches LangSmith; automation rules cannot resurrect it. Errors are sampled at the same rate as successes unless you force full tracing on a path.
- For high-risk routes (payments, admin, HITL), force full tracing with `tracing_context` / a dedicated project at rate `1.0`, or always log failures to Cloud Logging / your APM even when the LangSmith sample drops the run.
- Align retention with policy (base vs extended retention on the LangSmith plan).

### 8.6 Feedback API (thumbs, scores)

Link user feedback to the run id so online quality is measurable. **Generate a `run_id` up front**, pass it in config, and return it to the client:

```python
import uuid
from langsmith import Client

client = Client()

def invoke_and_return_run_id(graph, inputs: dict, thread_id: str) -> dict:
    run_id = str(uuid.uuid4())
    config = {
        "run_id": run_id,  # LangSmith / RunnableConfig recognizes this
        "configurable": {"thread_id": thread_id},
        "metadata": {"user_id": thread_id},
        "tags": ["prod"],
    }
    result = graph.invoke(inputs, config=config)
    return {"result": result, "run_id": run_id}

def record_feedback(run_id: str, score: int, comment: str | None = None) -> None:
    """score: 1 = thumbs up, 0 = thumbs down (or use continuous scores)."""
    client.create_feedback(
        run_id=run_id,
        key="user_thumbs",
        score=score,
        comment=comment,
    )
```

Frontend must send the `run_id` returned by the API with every thumbs-up/down control.

### 8.7 Annotation queues, online evaluators, automation rules

| Capability | Use for |
|------------|---------|
| **Annotation queues** | Human review of sampled/failed runs; gold labels for offline datasets |
| **Online evaluators** | Auto-score production runs (toxicity, helpfulness, task success) |
| **Automation rules** | Route runs to queues, Slack/PagerDuty on regressions, tag low scores |

**Standards:**
- Feed annotation outcomes back into offline datasets.
- Start online evaluators on a **sample** until cost and noise are understood.
- Alert on spikes in error rate, cost per run, thumbs-down rate, or guardrail blocks.

### 8.8 Evaluations in CI (pytest / Vitest) and experiment comparison

```python
# pytest + LangSmith + openevals (Python)
import pytest
from langsmith import testing as t
from openevals.llm import create_llm_as_judge
from openevals.prompts import CORRECTNESS_PROMPT

correctness = create_llm_as_judge(
    prompt=CORRECTNESS_PROMPT,
    feedback_key="correctness",
    model="openai:gpt-4o-mini",
)

@pytest.mark.langsmith
def test_support_answer():
    t.log_inputs({"question": "What is your refund policy?"})
    answer = my_chain.invoke({"question": "What is your refund policy?"})
    t.log_outputs({"answer": answer})
    t.log_reference_outputs({"answer": "Refunds are available within 30 days..."})
    result = correctness(
        inputs={"question": "What is your refund policy?"},
        outputs={"answer": answer},
        reference_outputs={"answer": "Refunds are available within 30 days..."},
    )
    assert result["score"] >= 0.5
```

**Standards:**
- Gate merges/deploys on offline eval suites against a fixed dataset.
- Compare experiments in LangSmith (side-by-side) when changing prompts, models, or retrieval.
- Name experiments with version metadata: `support-prompt-v3-gpt4o`.
- CI cost: run a small smoke subset with a cheap judge on every PR; the full suite nightly or before release (§7.1 item 9).

### 8.9 Prompt management (Prompt Hub)

```python
from langsmith import Client

client = Client()

# Pull a versioned prompt for runtime use
prompt = client.pull_prompt("support-system-prompt:v3")
# or: client.pull_prompt("support-system-prompt:latest")  # avoid :latest in prod if possible

# After editing in Studio / Hub, commit and tag (CLI or UI):
# - commit message describes the change
# - tag immutable versions (v1, v2, v3) used by prod config
```

**Standards:**
- Production reads a **pinned tag/commit**, not floating `latest`, unless you have full eval gates.
- Store `prompt_version` in run metadata (see 8.3).
- Local repo copies of prompts are fine for review; Hub is source of truth when the team uses it.

### 8.10 Studio, dashboards, and alerts

| Tool | Role |
|------|------|
| **LangSmith Studio** | Interactive debug of graphs/agents (step through state, interrupts) |
| **Project dashboards** | Latency, cost, error rate, feedback aggregates |
| **Alerts** | Thresholds on error %, cost, latency, feedback |

**Standards:**
- Debug failing prod `thread_id`s in Studio with the same graph version when possible.
- Dashboard at least: p50/p95 latency, cost/run, error rate, thumbs-down rate, tool failure rate.
- Alert owners and runbooks documented next to the project.

### 8.11 OpenTelemetry and API keys

- Prefer LangSmith native tracing first; add **OpenTelemetry export** when the org standard requires OTel (use supported LangSmith/LangChain OTel integration paths).
- **Personal API keys**: local dev only.
- **Service keys**: staging/prod; rotate on schedule; least privilege; never embed in frontend.
- Restrict key access by environment; separate keys per env when possible.

### 8.12 Observability checklist

- [ ] `LANGSMITH_TRACING=true` in staging and prod
- [ ] Separate projects: `*-dev` / `*-staging` / `*-prod`
- [ ] Service keys in prod; secrets manager only
- [ ] Region endpoint set if not US
- [ ] `user_id`, `thread_id`, versions in metadata; env/feature in tags
- [ ] `@traceable` on critical non-LangChain helpers
- [ ] PII masking / field hiding where required
- [ ] Sampling policy documented; high-risk routes fully traced or failures logged outside LangSmith (§8.5 / §12.4)
- [ ] Feedback API wired to UI thumbs
- [ ] Offline evals in CI; experiments compared on change
- [ ] Prompts pinned by version in prod
- [ ] Dashboards + alerts for latency, cost, errors, feedback

---

## 9. Cost & Performance Optimization

1. **Model routing** — Route simple tasks to cheaper/faster models.
2. **Caching** — Exact-match LLM caches (§9.1) and **provider prompt caching** (§9.6): fixed parts of the prompt first, changing parts last.
3. **Parallel calls** — `.batch()` / `.abatch()` run calls concurrently with controlled concurrency. This saves time, **not money**: each call is billed at the normal price. For offline bulk work use the providers' **Batch APIs** (§9.10).
4. **Prompt optimization** — Shorter, clearer prompts reduce tokens; short tool descriptions and capped tool results (§5.0, §5.9).
5. **Reasoning settings** — Set reasoning effort / thinking budget per step; low or none for routing, grading, rewriting, extraction and summarising (§9.7).
6. **Output caps** — `max_tokens` on every model (§9.8).
7. **Streaming** — Always stream user-facing responses.
8. **Async** — Use `ainvoke` / `astream` in async web frameworks; never block the event loop inside async nodes.
9. **Rate limiting** — Protect providers and your own API (Redis / gateway in multi-instance).
10. **Context size** — Trim or summarize history before context limits; keep system + tool pairs intact (§9.5).
11. **Measure** — Token usage per run and per user, enforced against a budget (§9.9, §12.5).

### 9.1 LLM cache setup

```python
from langchain_core.globals import set_llm_cache
from langchain_core.caches import InMemoryCache
# from langchain_community.cache import SQLiteCache, RedisCache

# Dev / single process
set_llm_cache(InMemoryCache())

# Prod examples (pick one; pin package versions):
# set_llm_cache(SQLiteCache(database_path=".langchain.db"))
# set_llm_cache(RedisCache(redis_=redis_client))
```

**Standards:** Cache only deterministic calls (temperature 0, stable prompts). Do not cache user-specific sensitive completions without a privacy review. Namespace keys by model + prompt version.

### 9.2 Rate limiting

```python
from langchain_core.rate_limiters import InMemoryRateLimiter
from langchain_openai import ChatOpenAI

# Process-local only — fine for demos; NOT shared across Cloud Run instances
rate_limiter = InMemoryRateLimiter(
    requests_per_second=2,
    check_every_n_seconds=0.1,
    max_bucket_size=10,
)
model = ChatOpenAI(model="gpt-4o-mini", temperature=0, timeout=30, rate_limiter=rate_limiter)
```

**Production:** enforce limits at the **API gateway** or with **Redis** (see §5.10 RateLimitMiddleware). Do not rely on `InMemoryRateLimiter` alone for multi-instance deploy.

### 9.3 Async rules

- In **async** FastAPI / LangGraph nodes: use `ainvoke`, `astream`, `httpx.AsyncClient`, async DB drivers.
- **Never** call blocking `time.sleep`, sync `requests`, or sync DB drivers inside `async def` nodes without `asyncio.to_thread`.
- Prefer async checkpointers (`AsyncPostgresSaver`) when the server is async-first.
- Node **timeouts** require async nodes (see §5.13).

### 9.4 Structured output strategies

| Model capability | Preferred approach |
|------------------|-------------------|
| Tool / function calling | `model.with_structured_output(Schema)` or tool calls |
| JSON mode only | `with_structured_output(Schema, method="json_mode")` + validation |
| Neither | Prompt for JSON + Pydantic parse + **retry once** on `ValidationError` |

```python
from pydantic import BaseModel, ValidationError
from langchain.chat_models import init_chat_model

class Route(BaseModel):
    next: str
    reason: str

model = init_chat_model("openai:gpt-4o-mini", temperature=0, timeout=30)

# Preferred when supported
structured = model.with_structured_output(Route)

# Fallback: parse + one retry
def parse_route(text: str) -> Route:
    try:
        return Route.model_validate_json(text)
    except ValidationError:
        fixed = model.invoke(
            f"Return valid JSON for schema {Route.model_json_schema()}:\n{text}"
        )
        return Route.model_validate_json(fixed.content)
```

For `create_agent`, prefer tools with Pydantic `args_schema` and structured tool results over free-text parsing.

### 9.5 Message trimming / summarization

```python
from langchain_core.messages.utils import trim_messages

# Keep system message + recent turns within a token budget
trimmed = trim_messages(
    messages,
    max_tokens=4000,
    strategy="last",
    token_counter=model,  # or a len-based counter
    include_system=True,
    start_on="human",
)
```

When history is long-lived, use `SummarizationMiddleware` (or a dedicated summarize node) instead of unbounded growth. Never drop an `AIMessage` with `tool_calls` without its matching `ToolMessage`s (§4.7, §5.6).

```python
from langchain.agents import create_agent
from langchain.agents.middleware import SummarizationMiddleware

agent = create_agent(
    model=model,
    tools=tools,
    checkpointer=checkpointer,
    middleware=[
        SummarizationMiddleware(
            model="openai:gpt-4o-mini",   # summarise with a cheap model
            trigger=("tokens", 6000),     # trigger on size, not on every turn
            keep=("messages", 20),        # recent turns kept verbatim
        ),
    ],
)
```

**Trade-off:** each summary is itself an LLM call that re-reads the old history. Trigger on **size** (tokens or fraction of the context window), never on every turn or every N turns regardless of length. Summarising also changes the start of the history, which resets provider prompt caching for that thread (§9.6) — another reason not to do it often.

### 9.6 Provider prompt caching

OpenAI, Anthropic and Gemini bill repeated input at a large discount when the **start** of the prompt is identical to a recent call (a cached prefix). Anything that changes near the start breaks the cache for everything after it.

**Order every request from most stable to least stable:**

```text
1. System prompt (fixed text; few-valued variants such as role)   ← never per-turn text
2. Tool definitions (same tools, same order)
3. Fixed documents / few-shot examples / lecture or book material
4. Conversation history (append-only)
5. Changing context: retrieved chunks, per-user hints, the new question   ← last
```

**Rules:**
- No timestamps, request ids, user names, counters or "turn N" hints in the system prompt. Put them at the end (transient message via `wrap_model_call`, §5.9).
- Keep the tool list and its order stable within a conversation; build tool schemas deterministically.
- Prefer appending to history over rewriting it (trimming and summarising reset the cache from that point).
- Providers have a minimum cacheable length (around 1k tokens or more) and a short lifetime (minutes); caching helps most for long fixed prefixes reused within a session.
- **OpenAI** and **Gemini** (2.5+) cache automatically; you only need the ordering. Gemini also offers explicit cached content for very large fixed documents.
- **Anthropic** needs explicit cache markers (`cache_control`):

```python
from langchain_anthropic import ChatAnthropic
from langchain_anthropic.middleware import AnthropicPromptCachingMiddleware
from langchain_core.messages import SystemMessage

# Agents: middleware adds cache_control to the stable prefix
agent = create_agent(
    model=ChatAnthropic(model="claude-sonnet-4-5", max_tokens=2048, timeout=30),
    tools=tools,
    system_prompt=LONG_FIXED_PROMPT,
    middleware=[AnthropicPromptCachingMiddleware(ttl="5m")],
)

# Plain calls: one-line marker on the fixed block
system = SystemMessage(content=[
    {"type": "text", "text": LONG_FIXED_PROMPT, "cache_control": {"type": "ephemeral"}},
])
```

**Verify it works:** `AIMessage.usage_metadata["input_token_details"]` reports `cache_read` (and `cache_creation` on Anthropic). If `cache_read` stays 0 across turns, something near the start of the prompt is changing.

### 9.7 Reasoning / "thinking" models

Reasoning tokens are billed as **output** and can exceed the visible answer many times over. Defaults differ per model, and many models think by default (for example Gemini 3 Flash thinks at a medium level unless told otherwise). Set the reasoning level explicitly on every reasoning-capable model, per step, like temperature.

#### 9.7.1 What LangChain standardises — and what it doesn't

| Need | Standard across providers? | How |
|------|---------------------------|-----|
| Does this model reason? | **Yes** | `model.profile["reasoning_output"]` (`True` / `False`; key missing = unknown) |
| Model's output ceiling | **Yes** | `model.profile["max_output_tokens"]` |
| How many thinking tokens were used | **Yes** | `msg.usage_metadata["output_token_details"]["reasoning"]` (already **included** in `output_tokens`) |
| The thinking text itself | **Yes** | `msg.content_blocks` → blocks with `type == "reasoning"` |
| **Setting** the reasoning level | **No** | Each integration has its own parameter (table below) |
| "Stopped at the output limit" signal | **No** | Each provider's own value in `response_metadata` (§9.8) |

```python
from langchain.chat_models import init_chat_model

model = init_chat_model("openai:gpt-5-mini")
profile = model.profile or {}
if profile.get("reasoning_output") is False:
    ...   # not a reasoning model: send no reasoning setting
```

`model.profile` comes from LangChain's model data, so it can be missing for very new, custom or self-hosted models (and on older package versions). Treat a missing key as **unknown**, not as "no".

**Setting the level — per provider:**

| Class | Parameter | Values |
|-------|-----------|--------|
| `ChatOpenAI` | `reasoning_effort` (or `reasoning={"effort": ...}` on the Responses API) | model-specific words, e.g. `minimal` / `low` / `medium` / `high` |
| `ChatGoogleGenerativeAI` (Gemini 3+) | `thinking_level` | model-specific words; e.g. Gemini 3.7 Flash accepts `low` / `medium` / `high` but **not** `minimal` |
| `ChatGoogleGenerativeAI` (Gemini 2.5) | `thinking_budget` | tokens; `0` = off (Flash only), `-1` = dynamic |
| `ChatAnthropic` | `thinking={"type": "enabled", "budget_tokens": N}` (newer versions also `reasoning_effort`) | off unless enabled; `budget_tokens` < `max_tokens` |
| `ChatOllama` | `reasoning` | `True` / `False` (on/off; no levels) |

Accepted values change from one model version to the next. **Never hard-code level names in code**; keep them in config or a master table (below).

#### 9.7.2 Which level for which step

| Step type | Reasoning setting |
|-----------|-------------------|
| Routing, grading/judging, query rewriting, extraction, classification, summarising, formatting | none / minimal / lowest the model allows |
| Ordinary answers from supplied context | low (raise only if evals show a gain) |
| Multi-step maths, planning, code, long derivations | medium / high |

```python
from langchain_openai import ChatOpenAI
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_anthropic import ChatAnthropic

# Model names are examples — use the models registered in your config.
router = ChatOpenAI(model="gpt-5-mini", reasoning_effort="minimal", max_tokens=200, timeout=30)
writer = ChatGoogleGenerativeAI(model="gemini-3-flash", thinking_level="low", max_tokens=4000, timeout=60)
grader = ChatGoogleGenerativeAI(model="gemini-2.5-flash", thinking_budget=0, max_tokens=300, timeout=30)
planner = ChatAnthropic(
    model="claude-sonnet-4-5", max_tokens=8000, timeout=120,
    thinking={"type": "enabled", "budget_tokens": 4000},
)

# Per-call override without a new client
deep = writer.bind(thinking_level="high")
```

#### 9.7.3 Config-driven reasoning (no level names in code)

Keep, per model: **which parameter** to send and **which levels** it accepts (display name → value sent, ordered least → most thinking). Steps refer to a level by name; one helper turns "step + model" into call-time kwargs. A new model with new level names is then a data change, not a code change.

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class ReasoningLevel:
    name: str      # what steps / UIs refer to, e.g. "Low"
    value: str     # what the provider accepts, e.g. "low" or "512"
    order: int     # 1 = least thinking

REASONING = {      # load from DB / YAML in practice
    "google_genai:gemini-3.7-flash": ("thinking_level",
        [ReasoningLevel("Low", "low", 1), ReasoningLevel("Medium", "medium", 2), ReasoningLevel("High", "high", 3)]),
    "openai:gpt-5-mini": ("reasoning_effort",
        [ReasoningLevel("Minimal", "minimal", 1), ReasoningLevel("Low", "low", 2), ReasoningLevel("High", "high", 3)]),
}
STEP_LEVEL = {"route": "minimal", "rewrite": "low", "answer": None, "plan": "high"}  # None = model default
SCALE = {"none": 0, "minimal": 1, "low": 2, "medium": 3, "high": 4, "xhigh": 5}

def reasoning_kwargs(model_id: str, step: str) -> dict:
    """kwargs for this model and step; {} = send nothing (model default)."""
    wanted = STEP_LEVEL.get(step)
    entry = REASONING.get(model_id)
    if not wanted or not entry:
        return {}
    param, levels = entry
    exact = next((l for l in levels if l.name.lower() == wanted), None)
    if exact is None:      # e.g. "minimal" on a model whose lowest level is "low": nearest, cheaper on ties
        scaled = [l for l in levels if l.name.lower() in SCALE] or levels
        exact = min(scaled, key=lambda l: (abs(SCALE.get(l.name.lower(), 0) - SCALE.get(wanted, 0)), l.order))
    value = int(exact.value) if param == "thinking_budget" else exact.value
    return {param: value}

llm = init_chat_model(model_id, max_tokens=2048, timeout=60)
resp = llm.bind(**reasoning_kwargs(model_id, "rewrite")).invoke(prompt)
```

**Fallback:** if the provider rejects the reasoning parameter (an error naming it), repeat the call **once** without it and log a warning. Do not retry other errors this way.

#### 9.7.4 Preserving reasoning across turns (OpenAI `reasoning.context`)

On the OpenAI Responses API, `reasoning.context` controls whether reasoning from **earlier turns** is fed into the next call:

| Value | Behaviour |
|-------|-----------|
| `auto` (or omitted) | The model's default |
| `current_turn` | Reasoning from the active turn only; earlier turns' reasoning is not carried forward |
| `all_turns` | Compatible reasoning items from earlier turns are rendered into the next call (only on models that support it, e.g. GPT-5.6, GPT-6.1 Sol) |

It only works when earlier reasoning actually reaches the next call: use the Responses API and chain turns with `previous_response_id` (or send the earlier `AIMessage` objects, not a text summary of them). In LangChain:

```python
from langchain_openai import ChatOpenAI

agent_llm = ChatOpenAI(
    model="gpt-6.1-sol",                 # example; must support all_turns
    use_responses_api=True,
    use_previous_response_id=True,       # chain turns server-side
    reasoning={"effort": "medium", "context": "all_turns"},
    max_tokens=4000,
    timeout=120,
)
```

**Rules:**
- Default to `auto` / omitted. Use `all_turns` for **multi-step agent work** where the next step depends on the previous step's reasoning (inspect → plan → patch), not for ordinary Q&A follow-ups.
- Carried-forward reasoning is billed as **input tokens** on every later call, so cost grows with conversation length; measure it on your eval set before enabling it.
- History flattened into one text prompt drops reasoning whatever this is set to. Gemini's equivalent (thought signatures on earlier AI messages) is lost the same way.
- `reasoning.context` is newer than most integrations' typed fields; check your `langchain-openai` version passes it through, and verify in a trace that earlier reasoning items appear in the request.

#### 9.7.5 Reasoning summaries (showing *why* to users)

Some providers return a readable **summary** of the model's thinking. It is useful for explainability UIs ("Show reasoning"), debugging prompts and reviewing graders. You have to ask for it, and each provider asks differently; reading it back is standard (`content_blocks` type `"reasoning"`).

| Provider | How to ask | Notes |
|----------|-----------|-------|
| OpenAI | `reasoning={"summary": "auto", "effort": "low"}` | Passing `reasoning=` switches `ChatOpenAI` to the Responses API; put `effort` in the same dict instead of a separate `reasoning_effort` |
| Gemini | `include_thoughts=True` (with `thinking_level` / `thinking_budget`) | Returns "thought summaries" |
| Anthropic | `thinking={"type": "enabled", ...}` | Thinking text comes back whenever thinking is on |
| Ollama | `reasoning=True` | Returned in `additional_kwargs["reasoning_content"]` on some versions |

```python
from langchain_openai import ChatOpenAI
from langchain_google_genai import ChatGoogleGenerativeAI

openai_llm = ChatOpenAI(model="gpt-5-mini", max_tokens=2000, timeout=60)
gemini_llm = ChatGoogleGenerativeAI(model="gemini-3-flash", max_tokens=2000, timeout=60)

resp = openai_llm.bind(reasoning={"effort": "low", "summary": "auto"}).invoke(prompt)
# or: resp = gemini_llm.bind(thinking_level="low", include_thoughts=True).invoke(prompt)

def reasoning_summary(msg) -> str:
    """Provider-neutral: content_blocks first, then the raw shapes as a fallback."""
    parts = [b["reasoning"] for b in (msg.content_blocks or [])
             if b.get("type") == "reasoning" and b.get("reasoning")]
    if not parts and isinstance(msg.content, list):
        for b in msg.content:
            if isinstance(b, dict) and b.get("type") == "reasoning":          # OpenAI raw
                parts += [s["text"] for s in b.get("summary") or [] if s.get("text")]
            elif isinstance(b, dict) and b.get("type") == "thinking":         # Gemini / Anthropic raw
                parts.append(b.get("thinking", ""))
    if not parts and msg.additional_kwargs.get("reasoning_content"):          # Ollama
        parts.append(msg.additional_kwargs["reasoning_content"])
    return "\n\n".join(p.strip() for p in parts if p and p.strip())

answer = resp.text            # text blocks only — never mix reasoning into the answer
why = reasoning_summary(resp)  # show behind a "Reasoning" button, or log for review
```

**Rules:**
- Request summaries only on calls whose reasoning someone will read (the user-facing answer, a grader under review), not on routing, rewriting or reranking calls.
- Keep the answer and the summary separate: build the answer from text blocks only (`msg.text`), never from all content blocks.
- Label it as the **model's own summary**, not its full internal reasoning, and as fallible as the answer. Do not present it as an audit trail or a guarantee.
- Summaries can add output tokens; measure them with the reasoning-token figure (§9.7.6).
- Treat summaries like answers for privacy: they may quote retrieved documents or user data. Apply the same PII redaction (§5.10) and retention rules before logging or storing them.
- Not every call returns one (simple prompts, non-reasoning models, some providers); hide the UI control when the summary is empty.
- If a provider rejects the summary parameter, repeat the call once without it (same fallback as §9.7.3).

#### 9.7.6 Measure it

```python
def reasoning_tokens(msg) -> int:
    return int(((msg.usage_metadata or {}).get("output_token_details") or {}).get("reasoning", 0) or 0)
```

Thinking tokens are already part of `output_tokens` — show them as "of which thinking", never add them again when costing.

**Rules:**
- Reasoning level is a per-step setting in config (next to model name and temperature), never hard-coded level names in code.
- Use `model.profile["reasoning_output"]` to tell whether a model reasons; send nothing to models that don't.
- Record the level in trace metadata; compare reasoning tokens across levels on your eval set before raising it.
- Leave `max_tokens` headroom for thinking (§9.8).
- Ask for reasoning summaries only where someone reads them; keep them out of the answer text (§9.7.5).

### 9.8 Output caps (`max_tokens`) and cut-off responses

Every model client sets `max_tokens` (OpenAI: `max_tokens` / `max_completion_tokens`; Anthropic: required `max_tokens`; Gemini: `max_tokens` / `max_output_tokens`; Ollama: `num_predict`). Size it to the step: a router needs tens of tokens, a grader a few hundred, a long answer a few thousand. On reasoning models the cap **includes thinking tokens** — leave headroom, or the model can spend the whole allowance thinking and return no answer.

**Never return a cut-off answer silently.** Each provider signals it differently:

| Provider | Signal in `response_metadata` |
|----------|------------------------------|
| Gemini | `finish_reason == "MAX_TOKENS"` |
| OpenAI chat completions | `finish_reason == "length"` |
| OpenAI Responses API | `status == "incomplete"` and `incomplete_details.reason == "max_output_tokens"` |
| Anthropic | `stop_reason == "max_tokens"` |
| Ollama | `done_reason == "length"` |

```python
_LIMIT = {"max_tokens", "max_output_tokens", "length"}

def hit_output_limit(msg) -> bool:
    meta = msg.response_metadata or {}
    reasons = [meta.get(k) for k in ("finish_reason", "stop_reason", "done_reason")]
    reasons.append((meta.get("incomplete_details") or {}).get("reason"))
    return any(str(r or "").lower().rsplit(".", 1)[-1] in _LIMIT for r in reasons)

resp = llm.invoke(prompt)
if hit_output_limit(resp):
    if resp.text.strip():
        ...  # partial answer: keep it, tell the user it was cut off and which limit applied
    else:
        ...  # ran out while thinking: retry ONCE at the lowest reasoning level, then report
```

**Rules:**
- Tell the user which limit stopped it (the step's cap, a per-user setting, or their remaining budget) and what to change.
- Ran out **while thinking** (no visible text): retry once at the model's lowest reasoning level — not when the limit is the user's budget (it would fail the same way). Charge both calls.
- Partial structured output (JSON, tool arguments) is invalid: treat a cut-off as a failure for parsers, not a success.
- Mark cut-off calls in usage logs so recurring ones show up (raise the cap or shorten the prompt).

### 9.9 Measuring usage per run and per user

Measure tokens where you can act on them: per run, per user, per agent version. The code (callback-based metering and a middleware that stops a run at its budget) is in §12.5.

- `AIMessage.usage_metadata` — input, output, cache and reasoning tokens for one call.
- `get_usage_metadata_callback()` (`langchain_core.callbacks`) — totals per model for everything inside a `with` block, provider-agnostic.
- LangSmith — cost dashboards per project, tag and metadata (`user_id`, `agent_version`).

### 9.10 Batch APIs for offline work

For work nobody is waiting on — evals, re-indexing summaries, bulk extraction, back-filling embeddings or labels — use the providers' asynchronous **Batch APIs** (OpenAI Batch, Anthropic Message Batches, Gemini Batch Mode). They are typically around half the price of the same calls made live, return results within hours (up to ~24 h), and have separate, higher rate limits. LangChain's `.batch()` is **not** this; call the provider SDK directly:

```python
# Offline bulk extraction via the OpenAI Batch API (provider SDK, not .batch())
import json
from openai import OpenAI

client = OpenAI()
with open("requests.jsonl", "w") as f:
    for doc in docs:
        f.write(json.dumps({
            "custom_id": doc.id,
            "method": "POST",
            "url": "/v1/chat/completions",
            "body": {
                "model": "gpt-4o-mini",
                "max_tokens": 300,
                "messages": [
                    {"role": "system", "content": EXTRACT_PROMPT},   # fixed → also prompt-cached
                    {"role": "user", "content": doc.text},
                ],
            },
        }) + "\n")

batch_file = client.files.create(file=open("requests.jsonl", "rb"), purpose="batch")
job = client.batches.create(
    input_file_id=batch_file.id, endpoint="/v1/chat/completions", completion_window="24h"
)
# Poll client.batches.retrieve(job.id); when status == "completed", download output_file_id
# and match results back by custom_id. Retry failed items in the next batch, not live.
```

### 9.11 Token cost review (quick map)

| Where tokens are wasted | Fix | Section |
|-------------------------|-----|---------|
| System prompt changes every turn | Stable prefix; changing context last | §9.6, §5.9 |
| Default reasoning everywhere | Per-step reasoning setting from config | §9.7 |
| Thinking uses the whole output cap | Headroom in `max_tokens`; detect cut-off; retry at lowest level | §9.8 |
| No output cap | `max_tokens` per step | §9.8 |
| Stacked retries | One retry layer per call path | §5.13 |
| Full transcript to every agent | Task + summaries to supervisor; minimal context to specialists | §5.5 |
| LLM call before `interrupt()` | Generate in previous node; approval node reads state | §5.12 |
| Many / verbose tools; large tool results | Short descriptions, dynamic selection, capped results | §5.0, §5.9 |
| Tools on steps that need none; tool called every turn | No tools by default; fetch fixed data in code; `create_agent(tools=[])` | §5.1, §9.12 |
| Model guardrail on every reply | Only where required; after deterministic checks; sampled; cheapest passing model | §5.10 |
| Large or duplicated RAG context | Fetch 8–20, rerank to 3–5, dedupe, context budget | §5.11 |
| Summarising every turn | Size-triggered `SummarizationMiddleware` with a cheap model | §9.5 |
| Live calls for offline work | Provider Batch APIs | §9.10 |
| Expensive evals on every PR | Cheap judges, cached results, sampled online judges | §7.1 |

### 9.12 Token cost of tools

Tools are the reason "agents for simple linear tasks" (§14) and "linear chain → LCEL only" (§5.4) are anti-patterns: they cost tokens twice.

1. **Definitions on every call.** Each tool's name, description and JSON schema is sent with every model call in the run, whether the tool is used or not. Ten tools with modest schemas can add a few thousand input tokens to every call, multiplied by every step of every turn.
2. **An extra round-trip per tool call.** A turn that calls one tool is at least **two** model calls: the first decides to call the tool, the second reads the result and answers. The second call re-reads the system prompt, the tool definitions, the whole history and the tool result. *N* sequential tool calls means *N + 1* full-prompt calls, and the tool results then stay in the history for every later turn.

| Option | Model calls per turn | Tool tokens | Use when |
|--------|---------------------|-------------|----------|
| Plain LCEL (`prompt \| model`) | 1 | none | Fixed steps; the code knows what to fetch |
| `create_agent(model, tools=[])` | 1 | none | Multi-turn chat needing checkpointer / middleware / streaming, but no tools |
| Fetch in code, then one call | 1 (+ the fetch, no LLM) | none | A lookup that happens every turn (profile, order, retrieval) |
| `create_agent(model, tools=[...])` | 1 + number of tool calls | definitions on every call + results in history | The model must decide whether, which or how often to call a tool |

**Rules:**
- A tool that is called on (almost) every turn is not a decision — fetch it in code and put the result in the prompt.
- Keep the toolset small and descriptions short (§5.0); select tools per call when the set is large (§5.9).
- Cap tool results (§5.9) — they are re-read on every later call.
- Measure it: compare `usage_metadata` input tokens with and without the toolset on the same eval set before adding a tool.

---

## 10. Security Guidelines

- Never hardcode API keys or secrets.
- Validate and sanitize all user inputs before they reach prompts or tools.
- Apply least-privilege to tools (especially code execution, database, or web tools).
- Be cautious with prompt injection — use structured outputs and input guards where possible.
- Redact PII before logging or sending to external models when required.

---

## 11. Full-Stack Standard: React + FastAPI + Firebase

This section defines the recommended architecture and coding standards when building a LangChain / LangGraph application with:

- **Frontend**: React (TypeScript preferred)
- **Backend API**: FastAPI
- **Datastore / Auth**: Firebase (Firestore + Firebase Authentication)

### 11.1 High-Level Architecture

```text
React (TypeScript)
    │  HTTPS + Firebase Auth token
    ▼
FastAPI
    │  - Verifies Firebase ID token
    │  - Runs LangGraph / LCEL agents
    │  - Streams responses (SSE)
    ▼
Firebase
    ├── Authentication (users)
    ├── Firestore (conversations, long-term memory, metadata)
    └── (Optional) Storage (files, images)
```

**Principles:**
- FastAPI owns all LLM / agent logic. React never calls LLM providers directly.
- Firebase Auth is the source of truth for identity.
- Firestore stores conversation threads, checkpoints metadata, and long-term memory.
- All agent runs are scoped to an authenticated `user_id` + `thread_id`.

### 11.2 Recommended Monorepo / Project Structure

```text
my-app/
├── backend/                        # FastAPI + LangChain
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── auth/
│   │   │   └── firebase.py         # Token verification
│   │   ├── agents/
│   │   │   └── research_agent.py
│   │   ├── tools/
│   │   ├── api/
│   │   │   ├── chat.py             # Chat / streaming endpoints
│   │   │   └── threads.py
│   │   └── db/
│   │       └── firestore.py
│   ├── requirements.txt / pyproject.toml
│   └── .env
├── frontend/                       # React + TypeScript
│   ├── src/
│   │   ├── api/                    # Typed API client
│   │   ├── auth/                   # Firebase Auth hooks
│   │   ├── components/
│   │   │   ├── Chat.tsx
│   │   │   └── MessageList.tsx
│   │   ├── hooks/
│   │   │   └── useChatStream.ts
│   │   └── App.tsx
│   ├── package.json
│   └── .env
└── README.md
```

### 11.3 Backend (FastAPI) Standards

#### Authentication with Firebase

```python
# app/auth/firebase.py
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import firebase_admin
from firebase_admin import auth, credentials

# Initialize once
if not firebase_admin._apps:
    cred = credentials.Certificate("serviceAccountKey.json")  # or from env
    firebase_admin.initialize_app(cred)

security = HTTPBearer()

# Sync dependency — auth.verify_id_token is blocking; do not call it inside async def (§9.3)
def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    try:
        decoded = auth.verify_id_token(credentials.credentials)
        return {
            "uid": decoded["uid"],
            "email": decoded.get("email"),
        }
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Firebase token",
        )
```

#### Chat Streaming Endpoint (SSE)

```python
# app/api/chat.py
import json
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from app.auth.firebase import get_current_user
from app.agents.research_agent import agent  # LangGraph agent
from langchain_core.messages import HumanMessage

router = APIRouter(prefix="/api", tags=["chat"])

class ChatRequest(BaseModel):
    message: str
    thread_id: str

@router.post("/chat/stream")
async def chat_stream(
    body: ChatRequest,
    user: dict = Depends(get_current_user),
):
    config = {
        "configurable": {
            "thread_id": f"{user['uid']}:{body.thread_id}",
        },
        "recursion_limit": 25,  # required on every invoke (§5.12)
    }

    async def event_generator():
        async for event in agent.astream_events(
            {"messages": [HumanMessage(content=body.message)]},
            config=config,
            version="v2",
        ):
            if event["event"] == "on_chat_model_stream":
                chunk = event["data"]["chunk"]
                # Prefer .text — some providers return list content blocks; str(content) becomes "[object Object]" on the client
                text = getattr(chunk, "text", None)
                if text is None:
                    content = chunk.content
                    if isinstance(content, str):
                        text = content
                    elif isinstance(content, list):
                        text = "".join(
                            b.get("text", "") if isinstance(b, dict) else getattr(b, "text", "") or ""
                            for b in content
                        )
                    else:
                        text = ""
                if text:
                    # JSON-encode so newlines inside tokens cannot break SSE framing
                    yield f"data: {json.dumps(text)}\n\n"
            # Optionally yield tool events, final answer, etc.

        yield f"data: {json.dumps('[DONE]')}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
    )
```

**Backend standards:**
- Always verify the Firebase ID token on every request (sync dependency or `asyncio.to_thread` — never block the event loop).
- Scope every `thread_id` with `user['uid']` to prevent cross-user access.
- Set `recursion_limit` on every invoke (§5.12).
- Prefer SSE (`text/event-stream`); **JSON-encode** each `data:` payload so tokens with newlines stay valid.
- Keep LangGraph agents and tools in separate modules.
- Never expose service account keys or OpenAI keys to the frontend.

### 11.4 Firestore Data Model

Recommended collections:

```text
users/{userId}
  - email, displayName, createdAt, preferences

threads/{threadId}
  - userId
  - title
  - createdAt
  - updatedAt
  - metadata

threads/{threadId}/messages/{messageId}
  - role: "human" | "ai" | "tool" | "system"
  - content
  - createdAt
  - toolCalls (optional)
  - metadata

users/{userId}/memories/{memoryId}          # Long-term memory
  - text / content
  - embedding (if using vector search)
  - createdAt
  - source
```

**Firestore standards:**
- Always include `userId` on every document that belongs to a user.
- Use security rules that enforce `request.auth.uid == resource.data.userId`.
- Prefer subcollections for messages under threads.
- Store only necessary message fields; large binary data belongs in Firebase Storage.
- For long-term memory, either:
  - Use Firestore + vector search extension, or
  - Keep a separate vector DB and store only references/metadata in Firestore.

### 11.5 Frontend (React + TypeScript) Standards

#### Firebase Auth Hook

```tsx
// src/auth/useAuth.ts
import { useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "./firebase";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
  }, []);

  return { user, loading };
}
```

#### Streaming Chat Hook

```tsx
// src/hooks/useChatStream.ts
import { useState, useCallback } from "react";
import { auth } from "../auth/firebase";

export function useChatStream(threadId: string) {
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const sendMessage = useCallback(async (text: string) => {
    setMessages((prev) => [...prev, { role: "human", content: text }]);
    setIsStreaming(true);

    const token = await auth.currentUser?.getIdToken();
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: text, thread_id: threadId }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => response.statusText);
      setMessages((prev) => [
        ...prev,
        { role: "ai", content: `Error ${response.status}: ${errText || "request failed"}` },
      ]);
      setIsStreaming(false);
      return;
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let aiContent = "";
    let buffer = ""; // leftover across reads — events may split mid-frame

    setMessages((prev) => [...prev, { role: "ai", content: "" }]);

    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? ""; // incomplete trailing frame stays in buffer

      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith("data: ")) continue;
        const payload = line.slice(6);
        let token: string;
        try {
          token = JSON.parse(payload);
        } catch {
          token = payload; // backward-compatible if server sent raw text
        }
        if (token === "[DONE]") continue;
        aiContent += token;
        setMessages((prev) => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "ai", content: aiContent };
          return updated;
        });
      }
    }

    setIsStreaming(false);
  }, [threadId]);

  return { messages, sendMessage, isStreaming };
}
```

**Frontend standards:**
- Use TypeScript.
- Never store Firebase service account or LLM API keys in the frontend.
- Always send the Firebase ID token in the `Authorization` header.
- Handle streaming with `ReadableStream` + incremental UI updates.
- Keep UI components pure; put API and auth logic in hooks.
- Show clear loading / streaming / error states.

### 11.6 Security Rules (Firestore)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /threads/{threadId} {
      allow read, write: if request.auth != null
                         && request.auth.uid == resource.data.userId;

      match /messages/{messageId} {
        allow read, write: if request.auth != null
                           && request.auth.uid == get(/databases/$(database)/documents/threads/$(threadId)).data.userId;
      }
    }

    match /users/{userId}/memories/{memoryId} {
      allow read, write: if request.auth != null
                         && request.auth.uid == userId;
    }
  }
}
```

### 11.7 End-to-End Standards Summary

| Concern | Standard |
|---------|----------|
| Auth | Firebase Auth → verify ID token in FastAPI on every request |
| Thread isolation | `thread_id = f"{uid}:{client_thread_id}"` |
| Streaming | SSE from FastAPI → React ReadableStream |
| Persistence | Firestore for threads/messages; LangGraph checkpointer for agent state |
| Long-term memory | Firestore collection or vector DB + metadata in Firestore |
| Secrets | Only in backend (`.env` / secret manager) |
| Frontend | TypeScript, hooks for auth & streaming, no direct LLM calls |

### 11.8 Deployment: Cloud Run + Firebase Hosting

Recommended production topology:

```text
Internet
   │
   ▼
Firebase Hosting  ──────────────────►  React SPA (static)
   │
   │  /api/**  (rewrite)
   ▼
Cloud Run (FastAPI + LangGraph)
   │
   ├── Secret Manager (API keys, Firebase service account)
   ├── Firestore
   ├── (Optional) Cloud Memorystore / Postgres for checkpointer
   └── LangSmith (tracing)
```

#### Backend — Cloud Run

**Container requirements:**
- Use an official Python slim image.
- Run with multiple workers only if the app is fully async-safe; prefer 1 worker + concurrency for streaming-heavy agents.
- Set a sufficient request timeout (SSE connections can be long-lived).
- Enable CPU always allocated if you need low-latency streaming.

**Example `Dockerfile`:**

```dockerfile
FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Cloud Run injects $PORT — bind to it
ENV PORT=8080
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
```

**Deploy (example):**

```bash
# Prefer IAM auth in production; --allow-unauthenticated is only for public demos.
gcloud run deploy langchain-api \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 1Gi \
  --cpu 1 \
  --timeout 300 \
  --concurrency 20 \
  --set-secrets="OPENAI_API_KEY=openai-key:latest,FIREBASE_CREDENTIALS=firebase-sa:latest"
```

**Cloud Run standards:**
- Store all secrets in **Secret Manager**, never in the container image or env files committed to git.
- Use a dedicated service account with least privilege (Firestore access, Secret Manager accessor).
- Set `--timeout` high enough for long agent runs / streaming (e.g. 300s).
- Prefer `--concurrency` tuned to your agent’s memory and LLM rate limits.
- Enable Cloud Logging + Error Reporting; forward key logs to LangSmith where useful.
- Use a custom domain + HTTPS (Cloud Run provides HTTPS by default).

#### Frontend — Firebase Hosting

**Build the React app:**

```bash
cd frontend
npm run build          # outputs to dist/ or build/
```

**`firebase.json` example:**

```json
{
  "hosting": {
    "public": "dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [
      {
        "source": "/api/**",
        "run": {
          "serviceId": "langchain-api",
          "region": "us-central1"
        }
      },
      {
        "source": "**",
        "destination": "/index.html"
      }
    ],
    "headers": [
      {
        "source": "**",
        "headers": [
          { "key": "X-Content-Type-Options", "value": "nosniff" },
          { "key": "X-Frame-Options", "value": "DENY" }
        ]
      }
    ]
  }
}
```

**Deploy:**

```bash
firebase deploy --only hosting
```

**Hosting standards:**
- Use Firebase Hosting rewrites to proxy `/api/**` to Cloud Run (avoids CORS and keeps a single origin).
- Serve the SPA with a catch-all rewrite to `index.html`.
- Set security headers (CSP, X-Frame-Options, etc.).
- Never put API keys in the frontend build.
- Use environment-specific Firebase projects (dev / staging / prod).

#### Environment & Secrets Checklist

| Item | Where it lives |
|------|----------------|
| `OPENAI_API_KEY` / other LLM keys | Secret Manager → Cloud Run |
| Firebase Admin SDK credentials | Secret Manager → Cloud Run |
| Firebase client config (apiKey, projectId…) | Frontend env (`VITE_…` / `REACT_APP_…`) — public by design |
| LangSmith API key | Secret Manager → Cloud Run |
| Firestore | Same GCP project (IAM) |

#### CI/CD Recommendations

1. **Backend**: On merge to `main` → build container → deploy to Cloud Run (Cloud Build or GitHub Actions).
2. **Frontend**: On merge to `main` → `npm run build` → `firebase deploy --only hosting`.
3. Run evaluation suite (LangSmith) as a required check before production deploy.
4. Use separate Firebase / GCP projects for staging and production.

#### Operational Standards

- Monitor Cloud Run latency, error rate, and concurrency.
- Monitor Firebase Auth and Firestore usage/quotas.
- Set budget alerts on LLM spend and GCP cost.
- Keep LangSmith tracing enabled in production (sample if volume is high).
- Document the exact deploy commands and required secrets in the project `README`.

---

## 12. Agents in Production

Building an agent that works in a notebook is easy. Running agents reliably in production requires deliberate engineering around reliability, safety, cost, observability, and operations.

This section defines production standards for LangChain / LangGraph agents.

### 12.1 Production Readiness Principles

1. **Assume failure** — LLMs, tools, and networks fail. Design for retries, fallbacks, and graceful degradation.
2. **Bound everything** — timeouts, max iterations, max tokens, max tool calls, concurrency.
3. **Observe everything** — traces, metrics, costs, and user feedback must be first-class.
4. **Least privilege** — tools and data access should be minimal and user-scoped.
5. **Human control** — high-impact actions require HITL or strong policy gates.
6. **Evaluate continuously** — offline evals + online monitoring, not one-time tests.
7. **Version and rollback** — prompts, tools, models, and graphs must be versioned and reversible.

### 12.2 Reliability Patterns

#### Timeouts, Retries, and Fallbacks

```python
from langchain_openai import ChatOpenAI

primary = ChatOpenAI(
    model="gpt-4o",
    timeout=30,
    max_retries=2,       # the only retry layer on this path
    max_tokens=2048,
)
fallback = ChatOpenAI(
    model="gpt-4o-mini",
    timeout=20,
    max_retries=1,
    max_tokens=2048,
)

# Model-level fallback
model = primary.with_fallbacks([fallback])

# Agent-level retry INSTEAD of client retries (then set max_retries=0 above):
# agent_with_retry = agent.with_retry(stop_after_attempt=3, wait_exponential_jitter=True)
```

**Standards:**
- Set explicit `timeout` and `max_tokens` on every model client; set the reasoning setting explicitly on reasoning models (§9.7).
- Retry at **one** layer per call path (§5.13); set client `max_retries=0` when a higher layer retries.
- Use `.with_fallbacks()` for provider or model failover.
- Use `.with_retry()` for transient errors only (rate limits, network).
- Cap agent steps (`max_iterations` / graph recursion limit).
- Fail fast with a clear user-facing error when budgets are exceeded.

#### Idempotency and Side Effects

- Tools that write data, send email, charge money, or trigger external systems must be **idempotent** or guarded by HITL.
- Pass a stable idempotency key (e.g. `thread_id + tool_call_id`) into side-effecting tools.
- Prefer “draft → approve → execute” for irreversible actions.

#### Circuit Breaking

- If a dependency (search API, DB, LLM provider) fails repeatedly, short-circuit for a cooldown period.
- Surface degraded mode to the user (“Search temporarily unavailable; answering from existing knowledge”).

### 12.3 Safety & Guardrails

| Layer | What to implement |
|-------|-------------------|
| **Input** | Prompt-injection checks, max input length, PII detection where required |
| **Tool** | Allow-lists, argument validation (Pydantic), rate limits per user |
| **Output** | Toxicity / policy filters, groundedness checks for RAG, schema validation |
| **Action** | HITL for high-risk tools; deny-by-default for unknown tools |
| **Data** | User-scoped retrieval; no cross-tenant leakage |

**Standards:**
- Validate every tool argument with a Pydantic schema.
- Never expose raw admin tools to end-user agents.
- Log and alert on policy violations.
- Keep a kill switch (feature flag) to disable an agent or specific tools instantly.

### 12.4 Observability (Required in Production)

Enable LangSmith (or equivalent) in every non-local environment:

```bash
export LANGSMITH_TRACING=true
export LANGSMITH_API_KEY=...
export LANGSMITH_PROJECT=my-agent-prod
```

**What to capture:**
- Full traces (LLM calls, tool calls, latency, tokens, cost)
- Custom metadata: `user_id`, `thread_id`, `agent_version`, `prompt_version`
- User feedback (thumbs up/down, corrections)
- Error rates by node / tool / model

**Standards:**
- Tag every run with version identifiers.
- Sampling is client-side (§8.5): errors are dropped at the same rate as successes unless you force full tracing. For high-risk or error-prone routes, set sampling rate `1.0` / use `tracing_context`, **or** always log failures to Cloud Logging / APM even when the LangSmith sample drops the run.
- Build dashboards for: p50/p95 latency, cost per run, tool success rate, fallback rate, user satisfaction.
- Review traces weekly for systematic failures.

### 12.5 Cost Control

| Technique | Guidance |
|-----------|----------|
| Model routing | Cheap model for simple intents; strong model only when needed |
| Caching | Semantic or exact cache for repeated queries |
| Bounded context | Summarize or trim history; avoid stuffing large docs |
| Tool budgets | Max tool calls per turn / per thread |
| Streaming | Improves UX without increasing cost; still meter tokens |
| Quotas | Per-user daily/monthly token or dollar limits, enforced in code (below) |
| Prompt caching | Stable prefix, changing context last (§9.6) |
| Reasoning / output caps | Per-step reasoning setting; `max_tokens` on every model (§9.7, §9.8) |
| Offline work | Provider Batch APIs, not live calls (§9.10) |

#### Enforcing per-user budgets

`get_usage_metadata_callback()` totals token usage per model for everything run inside the `with` block (any provider). Check the user's remaining quota **before** the run and charge it **after**:

```python
from langchain_core.callbacks import get_usage_metadata_callback

class BudgetExceeded(Exception):
    """Map to HTTP 429 with a clear message (quota, not rate limit)."""

def run_with_budget(agent, inputs: dict, config: dict, user_id: str) -> dict:
    remaining = quota_store.remaining_tokens(user_id)        # your DB / Redis
    if remaining <= 0:
        raise BudgetExceeded(f"Monthly token quota used up for {user_id}")

    with get_usage_metadata_callback() as cb:
        result = agent.invoke(
            inputs,
            config={**config, "metadata": {**config.get("metadata", {}), "user_id": user_id}},
        )

    # cb.usage_metadata: {"gpt-4o-mini": {"input_tokens": ..., "output_tokens": ..., "total_tokens": ...}, ...}
    used = sum(u.get("total_tokens", 0) for u in cb.usage_metadata.values())
    quota_store.charge(user_id, used, by_model=cb.usage_metadata)   # price per model → cost
    return result
```

To stop a run **mid-way** when it passes its own budget, check before each model call. Checking in `before_model` (not `after_model`) means the last message is never an `AIMessage` with unanswered `tool_calls`, so the history stays valid (§4.7):

```python
from langchain.agents.middleware import AgentMiddleware, AgentState, hook_config
from langchain.messages import AIMessage
from langgraph.runtime import Runtime

class TokenBudgetMiddleware(AgentMiddleware):
    """Stop the agent once AI messages in this thread exceed max_tokens_total."""

    def __init__(self, max_tokens_total: int):
        super().__init__()
        self.max_tokens_total = max_tokens_total

    @hook_config(can_jump_to=["end"])
    def before_model(self, state: AgentState, runtime: Runtime) -> dict | None:
        used = sum(
            (m.usage_metadata or {}).get("total_tokens", 0)
            for m in state["messages"]
            if isinstance(m, AIMessage)
        )
        if used >= self.max_tokens_total:
            return {
                "messages": [AIMessage(content="This request reached its token budget. Please narrow the question.")],
                "jump_to": "end",
            }
        return None

# middleware=[TokenBudgetMiddleware(max_tokens_total=50_000), ModelCallLimitMiddleware(run_limit=25), ...]
```

With a checkpointer this counts the whole thread (a per-thread budget); combine it with `run_with_budget` for per-user quotas and with `ModelCallLimitMiddleware` for call counts.

**Standards:**
- Track cost per successful task, not only per token.
- Alert on cost anomalies (spike per user or per agent version).
- Make expensive tools opt-in or rate-limited.

### 12.6 Scaling & Performance

- Prefer **async** (`ainvoke` / `astream` / `astream_events`) in web servers.
- Use horizontal scaling (Cloud Run, Kubernetes) with stateless API instances.
- Externalize checkpointer and store (Postgres, Redis) — do not keep memory only in process.
- Tune concurrency carefully; LLM providers have rate limits.
- For long-running agents, use background jobs + polling/webhooks instead of holding HTTP connections open indefinitely (or use SSE with clear timeouts).

**Standards:**
- Agent state must survive instance restarts (durable checkpointer).
- Separate “interactive chat” path from “batch / deep research” path when SLAs differ.
- Load-test streaming endpoints before launch.

### 12.7 Versioning & Rollout

Version all of the following:
- Agent graph / code
- Prompts (and system prompt logic)
- Tool schemas and implementations
- Model names / temperatures
- Evaluator sets

**Rollout pattern:**
1. Run offline evals on the new version
2. Deploy to staging with production-like traffic replay if possible
3. Canary / percentage rollout in production
4. Monitor latency, cost, error rate, and feedback
5. Rollback quickly if regressions appear

Keep a simple `AGENT_VERSION` (or git SHA) in every trace.

### 12.8 Online Evaluation & Feedback Loop

Production is not “done” after deploy.

1. **Collect feedback** — explicit (thumbs, ratings) and implicit (regeneration, abandonment).
2. **Sample traces** for human review (especially failures and low-rated runs).
3. **Add hard cases** to the offline dataset continuously.
4. **Re-run evals** on every prompt/model/graph change.
5. **Close the loop** — fix prompts, tools, or retrieval; then verify with evals.

Treat online metrics (CSAT, task success rate, tool error rate) as product KPIs.

### 12.9 Production Agent Checklist

Before exposing an agent to real users:

- [ ] Timeouts, retries, and fallbacks configured
- [ ] Max iterations / recursion limits set
- [ ] High-risk tools behind HITL or strong policy checks
- [ ] Tool arguments validated with Pydantic schemas
- [ ] User/tenant isolation on all data access
- [ ] LangSmith (or equivalent) tracing enabled with versions tagged
- [ ] Cost tracking and per-user quotas in place (token usage per run tracked against a per-user budget, §12.5)
- [ ] `max_tokens` and an explicit reasoning setting on every model (§9.7, §9.8)
- [ ] Prompt order is cache-friendly: fixed parts first, changing context last (§9.6)
- [ ] A single retry layer per call path (§5.13)
- [ ] Tool results size-capped; agents see only the tools they need (§5.0, §5.9)
- [ ] Durable checkpointer + store (not in-memory only)
- [ ] Streaming path tested under load
- [ ] Offline eval suite passing on golden dataset
- [ ] Kill switch / feature flag ready
- [ ] Runbooks for outages (provider down, cost spike, bad deploy)
- [ ] Privacy & retention policy applied to logs and memory

### 12.10 Anti-Patterns in Production

| Anti-Pattern | Risk | Better Approach |
|--------------|------|-----------------|
| No timeouts | Hung requests, exhausted workers | Explicit timeouts everywhere |
| Unlimited tool loops | Cost explosion, stuck agents | Max iterations + circuit breakers |
| In-memory only state | Lost conversations on deploy | Durable checkpointer |
| One model for everything | High cost or low quality | Route by intent complexity |
| No tracing | Impossible to debug | LangSmith from day one |
| Silent tool failures | Hallucinated recovery | Structured tool errors + fallbacks |
| Shared memory across users | Data leaks | Strict user namespacing |
| Deploy without evals | Regressions in production | Gated rollout on eval metrics |
| Full transcript to every agent | Token cost grows with every step | Supervisor sees task + summaries; specialists get minimal context (§5.5) |
| Changing system prompt every turn | Defeats prompt caching | Stable prefix; per-turn context at the end (§9.6) |
| Default reasoning effort everywhere | Hidden output-token cost | Per-step reasoning setting; low for routing/grading/rewriting (§9.7) |
| Hard-coded reasoning level names | Breaks when a model version drops or renames a level | Levels per model in config/master; nearest-level fallback (§9.7.3) |
| Ignoring `finish_reason` | Cut-off or empty answers shown as complete | Detect the output-limit signal per provider (§9.8) |
| Building the answer from all content blocks | Thinking text leaks into the answer | Answer from `msg.text`; summary via `content_blocks` type `reasoning` (§9.7.5) |
| Retries at every layer | Dozens of calls for one failure | One retry layer per call path (§5.13) |
| Agent with a tool that is called on every turn | An extra full-prompt model call every turn, plus tool definitions on every call | Fetch in code and put the result in the prompt (§5.1, §9.12) |

---

## 13. Documentation & Maintainability

- Keep a clear `README.md` with setup, architecture overview, and how to run evals.
- Document every public chain/agent with purpose, inputs, outputs, and example usage.
- Prefer prompt versioning (LangSmith Prompt Hub or local versioned files).
- Leave the codebase in a state where a new engineer can understand the data flow in under 15 minutes.

---

## 14. Common Anti-Patterns to Avoid

| Anti-Pattern                          | Better Approach                              |
|---------------------------------------|----------------------------------------------|
| Using `LLMChain` / legacy chains      | LCEL (`prompt \| model \| parser`)           |
| Hardcoded API keys                    | Environment variables / secrets manager      |
| Temperature > 0 for extraction        | Temperature = 0                              |
| God chains / huge nested pipelines    | Break into named sub-chains + LangGraph      |
| No error handling / no fallbacks      | `.with_fallbacks()` + `.with_retry()`        |
| Real LLM calls in unit tests          | Mock or Fake models                          |
| Agents for simple linear tasks        | Simple LCEL chain (tools cost tokens on every call — §9.12) |
| Ignoring token limits                 | Check context window + truncate/summarize    |
| Agent with tools for a no-tool step   | Plain LCEL call or `create_agent(tools=[])`  |
| No observability                      | Enable LangSmith from the start              |

---

## 15. Checklist Before Merging / Shipping

- [ ] All new code uses LCEL or LangGraph (no new legacy chains)
- [ ] Full type annotations on public functions
- [ ] Google-style docstrings on public APIs
- [ ] Unit tests with mocks for pure logic
- [ ] Integration tests marked and skippable
- [ ] Fallbacks / retries / timeouts where appropriate
- [ ] Provider circuit breakers + agent call limits for production agents (§5.14)
- [ ] Secrets loaded from environment
- [ ] LangSmith tracing configured
- [ ] Structured outputs used where possible
- [ ] Temperature set correctly for the task
- [ ] `max_tokens` and a reasoning setting on every model
- [ ] Reasoning level names kept in config, not code; `model.profile` used to detect reasoning models (§9.7)
- [ ] Cut-off responses detected per provider and reported, never returned silently (§9.8)
- [ ] Reasoning summaries requested only for user-facing/reviewed calls, kept separate from the answer, redacted like answers (§9.7.5)
- [ ] Prompt order cache-friendly (fixed parts first, changing context last)
- [ ] A single retry layer per call path
- [ ] Tool results size-capped; no tools on steps that need none; no tool that is called every turn (§9.12)
- [ ] Token usage per run tracked against a per-user budget
- [ ] No hardcoded credentials or PII in logs
- [ ] Code passes `ruff check` + `ruff format`

---

## 16. Quick Reference: Preferred Imports (Modern)

```python
# Core
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnablePassthrough, RunnableParallel, RunnableLambda
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage

# Models (install specific packages)
from langchain_openai import ChatOpenAI
from langchain_anthropic import ChatAnthropic

# Structured output
from pydantic import BaseModel, Field

# LangGraph
from langchain.agents import create_agent
from langgraph.graph import StateGraph, START, END
```

---

## 17. Remediation Reference — Corrected Code Snippets

**Changelog of before → after fixes.** The body sections (§4–§12) are authoritative; this appendix only records migrations from deprecated or incorrect snippets. Prefer the full examples in the body when implementing—use §17 when you need a quick “what was wrong / what to write instead” pair.

### 17.1 Agent factory: `create_agent` (not `create_react_agent`)

```python
# ❌ Deprecated
from langgraph.prebuilt import create_react_agent
agent = create_react_agent(model, tools=tools, checkpointer=checkpointer)

# ✅ Current standard
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI

model = ChatOpenAI(model="gpt-4o", temperature=0, timeout=30, max_retries=2)
agent = create_agent(
    model=model,
    tools=tools,
    checkpointer=checkpointer,
    # middleware=[...]  # optional guardrails, PII, HITL, limits
)
```

### 17.2 Safe calculator tool (no `eval`)

```python
# ❌ Unsafe — arbitrary code execution
@tool
def calculator(expression: str) -> str:
    return str(eval(expression))

# ✅ Safe AST-limited arithmetic
import ast
import operator
from langchain_core.tools import tool

@tool
def calculator(expression: str) -> str:
    """Evaluate a basic arithmetic expression. Supports +, -, *, /, **."""
    ops = {
        ast.Add: operator.add,
        ast.Sub: operator.sub,
        ast.Mult: operator.mul,
        ast.Div: operator.truediv,
        ast.Pow: operator.pow,
        ast.USub: operator.neg,
    }

    def _eval(node):
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.left), _eval(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in ops:
            return ops[type(node.op)](_eval(node.operand))
        raise ValueError("Unsupported expression")

    try:
        return str(_eval(ast.parse(expression, mode="eval")))
    except Exception as e:
        return f"Error: {e}"
```

### 17.3 Supervisor routing with structured output + step limit

The supervisor routes from the task plus short notes, not the full message history (§5.5).

```python
import operator
from typing import Annotated, Literal, TypedDict
from pydantic import BaseModel, Field
from langchain_openai import ChatOpenAI
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import END
from langgraph.types import Command

class MultiAgentState(TypedDict):
    task: str
    notes: Annotated[list[str], operator.add]   # one-line result summaries
    step_count: int

class RouteDecision(BaseModel):
    next: Literal["researcher", "writer", "FINISH"] = Field(
        description="Next agent to run, or FINISH when done"
    )

MAX_STEPS = 8
supervisor_llm = ChatOpenAI(
    model="gpt-4o-mini", temperature=0, timeout=30, max_tokens=100
).with_structured_output(RouteDecision)

def supervisor_node(state: MultiAgentState) -> Command[Literal["researcher", "writer", END]]:
    if state.get("step_count", 0) >= MAX_STEPS:
        return Command(goto=END)

    progress = "\n".join(state.get("notes", [])) or "nothing yet"
    decision = supervisor_llm.invoke([
        SystemMessage(content="Choose next: researcher | writer | FINISH"),
        HumanMessage(content=f"Task: {state['task']}\n\nProgress:\n{progress}"),
    ])
    if decision.next == "FINISH":
        return Command(goto=END)
    return Command(goto=decision.next)
```

### 17.4 HITL: resume must execute tools (not jump to END)

```python
from typing import Annotated, Literal, TypedDict
from langchain_core.messages import ToolMessage
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import interrupt, Command
from langgraph.checkpoint.memory import InMemorySaver

class HITLState(TypedDict):
    messages: Annotated[list, add_messages]

tool_node = ToolNode([send_email])

def route_after_agent(state: HITLState) -> Literal["human_approval", END]:
    last = state["messages"][-1]
    return "human_approval" if getattr(last, "tool_calls", None) else END

def human_approval_node(state: HITLState) -> Command[Literal["tools", "agent"]]:
    last = state["messages"][-1]
    decision = interrupt({
        "question": "Approve tool call(s)?",
        "tool_calls": last.tool_calls,
    })
    if decision.get("approved", False):
        return Command(goto="tools")  # ✅ run the tool
    # ✅ Pair every tool_call_id — do not use a bare AIMessage on reject
    rejection = [
        ToolMessage(
            content="Action rejected by user. Revise the plan.",
            tool_call_id=tc["id"],
            status="error",
        )
        for tc in (last.tool_calls or [])
    ]
    return Command(goto="agent", update={"messages": rejection})

workflow = StateGraph(HITLState)
workflow.add_node("agent", agent_node)
workflow.add_node("human_approval", human_approval_node)
workflow.add_node("tools", tool_node)
workflow.add_edge(START, "agent")
workflow.add_conditional_edges("agent", route_after_agent)
workflow.add_edge("tools", "agent")
hitl_agent = workflow.compile(checkpointer=InMemorySaver())

# Resume after human decision
# hitl_agent.invoke(Command(resume={"approved": True}), config=config)
```

### 17.5 Tracing env vars (`LANGSMITH_*`)

```bash
# ❌ Legacy aliases (still work, but not preferred in new standards)
export LANGCHAIN_TRACING_V2=true
export LANGCHAIN_API_KEY=...
export LANGCHAIN_PROJECT=my-app

# ✅ Current
export LANGSMITH_TRACING=true
export LANGSMITH_API_KEY=...
export LANGSMITH_PROJECT=my-app
# Optional region:
# export LANGSMITH_ENDPOINT=https://eu.api.smith.langchain.com
```

### 17.6 Evaluation with openevals (not LangChainStringEvaluator)

```python
# ❌ Deprecated
from langsmith.evaluation import LangChainStringEvaluator
qa_evaluator = LangChainStringEvaluator("qa")

# ✅ Current
from langsmith import evaluate
from openevals.llm import create_llm_as_judge
from openevals.prompts import CORRECTNESS_PROMPT

correctness_evaluator = create_llm_as_judge(
    prompt=CORRECTNESS_PROMPT,
    feedback_key="correctness",
    model="openai:gpt-4o-mini",
)

def correctness(run, example):
    return correctness_evaluator(
        inputs=example.inputs,
        outputs=run.outputs,
        reference_outputs=example.outputs,
    )

def exact_match(run, example):
    pred = run.outputs.get("output", "")
    ref = example.outputs.get("reference", "")
    return {"key": "exact_match", "score": pred.strip() == ref.strip()}

results = evaluate(
    lambda inputs: my_chain.invoke(inputs),
    data="my-dataset-name",
    evaluators=[exact_match, correctness],
    experiment_prefix="rag-v2",
)
```

### 17.7 Settings: pydantic-settings v2 `model_config`

```python
# ❌ Pydantic v1 style
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    openai_api_key: str
    class Config:
        env_file = ".env"

# ✅ pydantic-settings v2
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    openai_api_key: str
    langsmith_api_key: str | None = None
    model_name: str = "gpt-4o-mini"
    model_config = {"env_file": ".env"}

settings = Settings()
```

### 17.8 Dockerfile: respect Cloud Run `$PORT`

```dockerfile
# ❌ Hardcoded port only
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]

# ✅ Bind to platform-provided PORT
ENV PORT=8080
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
```

### 17.9 Rate limiting: shared store for multi-instance

```python
# Dev / single process: in-memory is fine
RateLimitMiddleware(max_calls=30, window_seconds=60)

# Production (Cloud Run / K8s): pass Redis (or use API gateway limits)
import redis
r = redis.Redis.from_url(os.environ["REDIS_URL"])
RateLimitMiddleware(max_calls=30, window_seconds=60, redis_client=r)
```

### 17.10 Cost tracking: prefer LangSmith over OpenAI-only callbacks

```python
# ❌ OpenAI-only
from langchain_community.callbacks import get_openai_callback
with get_openai_callback() as cb:
    chain.invoke(inputs)
    print(cb.total_cost)

# ✅ Provider-agnostic: enable LangSmith tracing and use project dashboards / run stats
# export LANGSMITH_TRACING=true
# export LANGSMITH_API_KEY=...
# Costs and token usage appear on the run and in project metrics for any provider.
```

### 17.11 Product naming: LangSmith Deployment

```text
# ❌ Old name in docs/runbooks
LangGraph Platform

# ✅ Current
LangSmith Deployment (Agent Server)
LangSmith Studio  (formerly LangGraph Studio)
LangSmith Observability / Evaluation / Deployment
```

### 17.12 Multi-provider models with `init_chat_model`

```python
from langchain.chat_models import init_chat_model

model = init_chat_model("openai:gpt-4o", temperature=0, timeout=30)
# model = init_chat_model("anthropic:claude-sonnet-4-5", temperature=0)
```

### 17.13 Minimal RAG retrieval pattern

Use the full working chain in **§5.11** (includes `format_docs`, metadata citations, optional Cohere rerank). Do not copy a partial snippet without a defined `retriever`.

### 17.14 Legacy chains: do not use `langchain-classic` for new work

```python
# ❌ Do not add to new projects
from langchain_classic.chains import LLMChain, ConversationChain

# ✅ LCEL
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

chain = prompt | model | StrOutputParser()
```

---

**This standard is intended to evolve.** Review and update it as LangChain, LangGraph, and production patterns continue to mature.

Happy building! 🦜🔗
