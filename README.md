# Assistance to Judges/Lawyers — v2 (React + FastAPI + Firestore)

A rebuild of the Streamlit app as a **FastAPI** backend and a **React + TypeScript + Tailwind v4**
frontend styled with **Material Design 3**. It uses Firebase Auth and Firestore, keeps case files
on the API machine's own disk, and follows the team's *React + FastAPI Coding Standards v1.7* and
*LangChain Coding Standards v1.5*. It starts with an empty database (see [Data model](#data-model)).

```
React SPA (served by FastAPI) ──HTTPS + Firebase ID token──►  FastAPI (a Google Cloud VM with a persistent disk)
   Firebase Auth (sign-in only)                                 ├─ verifies the token + allowlist on every request
                                                                ├─ LCEL chains (Gemini / GPT-4.1 / Qwen3), SSE streaming
                                                                ├─ jobs: indexing, Embed / Manage, judgement analysis
                                                                ├─ Firestore (cases, documents, threads, jobs, usage)
                                                                └─ local disk: DOCUMENTS_ROOT/<court>/<case-id>/ (PDFs + FAISS indexes)
```

The browser never sees an LLM key or service account, never talks to Firestore directly (the
security rules deny all client access), and reaches case files only through the API.

## What maps to what

| Streamlit tab | v2 |
|---|---|
| Login / Sign Up | `/login`: Firebase Auth in the browser; the API verifies the ID token and checks the email allowlist |
| Sidebar: token usage, model picker, logout | Same sidebar. Usage is now stored per user in Firestore, so it survives reloads |
| Case Details (search / load / save) | `/`: search and list cases · `/cases/new` · `/cases/:id` (details form) |
| Court Proceeding (+ audio recording) | `/cases/:id/proceedings`: upload, record in the browser (MediaRecorder), transcribe with Whisper, review, save |
| Documents | `/cases/:id/documents`. `constitution` and `Judgement` can be uploaded too, because there is no local folder any more |
| Ask the Assistant | `/cases/:id/assistant`: answers are streamed token by token, with a Stop button and per-answer sources |
| Embed / Manage | `/cases/:id/embeddings`: runs as a background job with progress and cancel |
| Analyze Judgement | `/cases/:id/analyses`: map-reduce runs as a job with "excerpt 3 of 10" progress and cancel |

Behaviour that changed on purpose:

* **Uploads return straight away and are indexed in the background.** Each document shows
  *Indexing… → Indexed · N chunks*.
* **Answers are never half-saved.** A turn is stored only when the answer finishes. A failed or
  stopped answer is not saved, and a cut-off answer is flagged.
* **Re-embed All keeps audio transcripts.** The old version re-embedded PDFs only and silently
  dropped `.txt` transcripts from the index.
* **Deleting a document no longer re-embeds the rest of its category.** The stored vectors are
  reused.
* **Document records are scoped per case.** The same filename in two cases used to overwrite one
  Firestore record.
* **A case's Court and Short Case Name can be edited at any time.** Changing the court moves the
  case's folder to the new court's folder; the short name is not part of any path.
* **Deletes ask for confirmation** in a dialog.

## Repository layout

```
backend/                      FastAPI (Python 3.11+)
  app/main.py                 app factory, middleware, lifespan singletons
  app/config.py               every backend constant, constants only: env settings and secrets (from backend/.env), tunables, model defaults, limits, collections
  app/core/                   JSON logs + request ids, error envelope, security headers, rate limit
  app/deps.py                 current user (Firebase token + allowlist), case-in-path, services
  app/api/v1/routes/          thin routers: health, meta, users, cases, documents, turns, analyses, jobs
  app/services/               business logic (cases, documents/indexing, chat, analysis, transcription, PDF export)
  app/repositories/           Firestore access
  app/llm/                    model registry (+ reasoning settings), prompts (verbatim), output helpers
  app/rag/                    text extraction, chunking, Gemini embeddings, FAISS store, context budget
  app/jobs/runner.py          long-running work: start → poll → cancel
  scripts/                    export_openapi.py
  tests/                      pytest (in-memory Firestore, temporary case-files folder, fake embeddings and LLM; no network)
frontend/                     React 19 + Vite + TypeScript (strict) + Tailwind v4 + TanStack Query
  src/features/<feature>/     api.ts → hooks.ts → types.ts → components/ for auth, layout, preferences,
                              users, cases, documents, proceedings, assistant, embeddings, analyses, jobs
  src/shared/api/schema.d.ts  generated API types (npm run gen:api)
  src/shared/                 request/upload/download/SSE helpers, M3 components, shared hooks
  src/styles/app.css          M3 tokens (colour roles generated by npm run gen:theme)
  scripts/                    generate-theme.mjs, generate-icons.mjs
Dockerfile                    one image: builds the React app, which FastAPI serves on the same address
.dockerignore, .gcloudignore  keep .env, keys and case files out of images and uploads
.github/workflows/ci.yml      lint, types, tests, audits, drift check for generated files
docs/STANDARDS_ADDENDUM.md    how the standards were applied, and the recorded exceptions
```

## Run locally

Prerequisites: Python 3.11+ (the Docker image uses 3.12), Node 24.12+ (the Firebase SDK requires it; `frontend/.nvmrc`), a Firebase project with **Email/Password** sign-in enabled, and a
service-account key for local use.

```bash
# 1. Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env            # fill in keys; set FIREBASE_* and GOOGLE_API_KEY at minimum (DOCUMENTS_ROOT optional)
uvicorn app.main:create_app --factory --reload --port 8000
#   API docs (local only): http://localhost:8000/api/docs

# 2. Frontend (new terminal)
cd frontend
npm ci
cp .env.example .env            # Firebase *web* config (public values)
npm run dev                     # http://localhost:5173  (proxies /api to :8000)
```

Checks: `cd backend && ruff check . && mypy app && pytest` · `cd frontend && npm run lint && npm run typecheck && npm test`.

Generated files (CI fails if any is stale):

* **API types:** after changing a schema, run `python -m scripts.export_openapi` (in `backend/`),
  then `npm run gen:api` (in `frontend/`).
* **Colour roles:** change the seed or custom colours in `frontend/scripts/generate-theme.mjs`, then
  `npm run gen:theme`. It rewrites the block between `/* GENERATED */` and `/* END GENERATED */`
  in `src/styles/app.css` and fails if any pair drops below 4.5:1 contrast.
* **Icons:** add the Material Symbol name to `frontend/scripts/generate-icons.mjs`, then
  `npm run gen:icons`.

`npm run gen` runs all three frontend generators.

## Deploy on Google Cloud (one VM: FastAPI serves the API and the app)

The API serves the built React app on its own address: `/api/...` is the API and every other path
is the app (`app/core/frontend.py`). One server, one HTTPS address, no CORS, and no proxy cutting
long streamed answers. Firebase is used only for **Authentication** and **Firestore**; there is no
Firebase Hosting, so the repo has no `firebase.json`.

Case files live on the server's disk, so use a machine whose disk survives restarts: a
**Compute Engine VM** with a persistent disk. (Cloud Run's own disk is wiped on every restart.)

1. **A service account for the VM** with *Cloud Datastore User* (Firestore). Attach it to the VM:
   the API then uses it automatically (Application Default Credentials), so leave
   `FIREBASE_SERVICE_ACCOUNT_FILE` empty and no key file is needed. Verifying ID tokens needs no
   extra role.
2. **Firestore security rules** (Firebase console → Firestore → Rules). Only the API reads and
   writes Firestore (the Admin SDK ignores rules), so deny every browser:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} { allow read, write: if false; }
     }
   }
   ```

   A database created in *production mode* already has these rules; check they were not loosened.
3. **Build and run** (from the repository root; the Firebase web config is public and goes into
   the build):

   ```bash
   docker build -t assistance-to-judges \
     --build-arg VITE_FIREBASE_API_KEY=… --build-arg VITE_FIREBASE_AUTH_DOMAIN=PROJECT.firebaseapp.com \
     --build-arg VITE_FIREBASE_PROJECT_ID=PROJECT --build-arg VITE_FIREBASE_APP_ID=… .
   docker run -d --restart unless-stopped -p 8080:8080 \
     -v /srv/judiciary/case-files:/case-files \
     -e DOCUMENTS_ROOT=/case-files -e ENVIRONMENT=prod -e FIREBASE_PROJECT_ID=PROJECT \
     -e AUTH_ALLOWED_EMAIL_DOMAINS=court.in \
     -e GOOGLE_API_KEY=… -e OPENAI_API_KEY=… -e GROQ_API_KEY=… -e COHERE_API_KEY=… \
     assistance-to-judges
   ```

   Without Docker: `cd frontend && npm ci && npm run build`, then run `uvicorn` in `backend/` as
   locally; the API finds `frontend/dist` on its own (or set `FRONTEND_DIST_DIR`).
4. **HTTPS in front** (an HTTPS load balancer, or Caddy/nginx on the VM) forwarding to port 8080.
   Add that domain to Firebase Authentication → Settings → **Authorized domains**.

* Run **one** API process: jobs run inside it, and FAISS writes are locked per process.
* **Back up `DOCUMENTS_ROOT`** (persistent-disk snapshots). It holds every case file and index;
  Firestore holds only metadata. The indexes can be rebuilt with Re-embed all, the files cannot.
* The API **refuses to start** in staging/prod without `AUTH_ALLOWED_EMAILS` or
  `AUTH_ALLOWED_EMAIL_DOMAINS`. Anyone can create a Firebase email/password account, so the
  allowlist is what keeps case files private.
* Keys: pass them as environment variables (or from Secret Manager); never bake `.env` into the image.
* `CORS_ORIGINS` is only for a frontend on another address (the Vite dev server); leave it at
  its default in production.
* Optional LangSmith tracing: `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, and for case material
  `LANGSMITH_HIDE_INPUTS=true` and `LANGSMITH_HIDE_OUTPUTS=true`.

**Which API keys are in use.** At startup the API logs the last 6 characters of
`GOOGLE_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY` and `COHERE_API_KEY`. A key set in Windows Environment
Variables or exported in the shell **wins over `backend/.env`** (`.env` never overrides a value
that is already set); when that happens the log says so with a warning. Remove the OS variable,
or change it there, if the wrong project is being billed. `.env` is in `.gitignore`,
`.dockerignore` and `.gcloudignore`, so it never reaches the repo or a container.

## Lawyers

* **Master → Advocates** (admins) holds each advocate's **Name** (required), **AOR Code**,
  **Mobile No** (10 digits starting 6–9, +91 allowed), **Email**, **Address**, **State** (from
  Master → States) and **Pin** (6 digits). Rows have edit and delete icons. Deleting removes the
  name from the dropdowns only; cases that list it keep it. Editing a name doesn't change cases
  already saved with the old one. (Stored in Firestore `lawyers`, API `/api/v1/lawyers`.)
* **Master → States** (admins) starts with India's 28 states and 8 union territories; admins
  can add or delete. Advocates whose address names a deleted state keep it.
* On **New Case / edit case**, Lawyers (Petitioners) and Lawyers (Respondents) are each picked
  from the advocates (dropdown + Add). Every row has **inactive** (no longer appearing for that
  side: kept, greyed out, for the record) and **delete** icons; lists show 5 rows, then scroll.
* The assistant gets the active lawyers, then "(no longer appearing: …)" for inactive ones.
* Cases saved before this kept one text per side: it is split into rows on new lines, commas
  and semicolons when the case is read, and those names stay allowed on that case even if they
  aren't in Master → Advocates.

## Chunking settings

Before a document is embedded it is split into chunks. **Chunking settings** (a collapsible
panel under the upload box on Documents, on Court proceedings and on Embed / Manage) set:

* **Chunk Size** (50–6,000 characters, default 2,000; 6,000 is about 1,500 English tokens):
  smaller chunks give sharper retrieval but many more chunks to embed, which takes longer and
  uses more of the embedding quota.
* **Chunk Overlap** (0–2,000 characters, default 350; about 1/6 of the size): text shared by
  neighbouring chunks. It is always kept below the chunk size.
* Rankers see each passage whole (up to 6,000 characters). Cohere bills a passage over 500
  tokens (about 2,000 characters) as several documents, and the app charges it the same way.

They are remembered in this browser and sent with every upload, recorded hearing, Embed button
and Embed / Manage run; each document's record notes the sizes it was embedded with. Documents
already embedded keep their chunks until embedded again.

## Embedding model

Documents and questions are embedded with the **Embed model enabled in the model master**
(Master → Add Model / Update Model, Model Type: Embed). `config.py` doesn't name a model.
New installations get `google_genai:gemini-embedding-2` ($0.20 per 1M tokens).

* Only one Embed model can be enabled, and it must be a Google (`google_genai`) model.
* `gemini-embedding-2` is sent Google's task instructions ("title: <file> | text: …" for
  passages, "task: question answering | query: …" for questions); other Gemini embedding
  models get the retrieval task types.
* **Changing it means embedding every document again**: vectors from two models can't be
  searched together. Documents embedded with the old model show **Older model · embed
  again**; a folder still on the old model isn't searched (Ask AI says so). The first
  document embedded again starts that folder's index afresh. Embed/Manage → "Embed pending
  documents" redoes a whole case. On the free tier, Google's daily embedding limit may
  spread this over a few days.
* To switch: disable the current Embed model, then add or enable the new one.

## Move Ask AI history from the Streamlit app

The Streamlit app saved each user's questions and answers per case in Firestore
`chat_history`. `backend/scripts/migrate_streamlit_chats.py` copies them into this app's
`threads` (one turn per question and its answer), so they appear under Ask AI for the same
user and case. The Streamlit data is only read, never changed.

1. Create each case in this app first (Case → New case), with the same case number.
2. From `backend/`, with `backend\.env` set up as for the API:
   ```
   python -m scripts.migrate_streamlit_chats            # dry run: lists what would be copied
   python -m scripts.migrate_streamlit_chats --apply    # copies
   ```
   If the Streamlit app used a different Firebase project, add
   `--source-credentials path\to\old-project-key.json`.
3. Safe to run again: questions already copied are skipped.

Copied answers keep their text, time and model name. Streamlit didn't record which passages an
answer cited, its token counts or its cost, so those are empty and nothing is charged.
Unanswered questions and Streamlit's "general" thread (no case) are listed and skipped.

**Analyze Judgement results** (Streamlit's `judgement_analyses`) are copied by
`backend/scripts/migrate_streamlit_analyses.py`, the same way:
```
python -m scripts.migrate_streamlit_analyses            # dry run
python -m scripts.migrate_streamlit_analyses --apply    # copies
```
Streamlit didn't record a case with an analysis, so each one goes to the case whose Judgement
folder holds a PDF with the same file name: upload the judgement under Documents → Judgement
first. If no case or several cases have it, add `--case <case id>` (e.g. `--case wp-c-640-2025`).

## Export Firestore (schema and data)

`backend/scripts/export_firestore.py` reads every collection, subcollections included, and writes
readable JSON plus a schema worked out from the documents (Firestore has no fixed schema). It only
reads. From `backend/`, with `backend\.env` set up as for the API:

```
python -m scripts.export_firestore                        # schema and data
python -m scripts.export_firestore --schema-only          # field names and types only
python -m scripts.export_firestore --collections cases,threads
python -m scripts.export_firestore --credentials path\to\other-project-key.json   # e.g. the Streamlit project
```

It writes `backend/firestore-export/<project>-<time>/`: `schema.md` (each collection's fields, types
and how many documents have them; never values), `schema.json`, and `data/<collection>.json`. The
data files hold users' and cases' information, so keep them private; the folder is git-, docker-
and gcloud-ignored. It costs one Firestore read per document.

For backups you can restore, use Google's managed export instead
(`gcloud firestore export gs://BUCKET`): it needs the Blaze plan and a Cloud Storage bucket, and
its files can be imported back but aren't readable.

## Menu

| Menu | Item | Opens |
|---|---|---|
| Case | New · Case Details · Court Proceedings · Analyze Judgement | `/cases/new`, `/cases/<id>`, `…/proceedings`, `…/analyses` |
| Documents | | `/cases/<id>/documents` |
| Ask AI | | `/cases/<id>/assistant` |
| Payment | | `/payment` (placeholder) |
| Master | Embed/Manage · Add Model · Update Model · Thinking Levels · Charges · Profile | `…/embeddings`, `/master/models/new`, `/master/models`, `/master/thinking-levels`, `/master/charges`, `/master/profile` |

* **Current case:** the picker at the right of the menu bar (inside the menu on narrow windows)
  chooses the case that Documents, Ask AI, Embed/Manage and the Case items work on. It is
  remembered between visits. With no case chosen, those items open the case list first.
* **Admins** (`AUTH_ADMIN_EMAILS` in `backend/.env`) see Add Model, Update Model, Thinking Levels and Charges. With the list
  empty, every user is an admin locally and nobody is in staging/prod.
* **Add Model** takes the Model Type, whether it is a Reasoning Model, the Model Id as
  `provider:model-name` (providers: `google_genai`, `openai`, `groq`), a Display Name and a Pricing
  Schedule. Lines can be dated ahead for announced price changes; one must be dated today or earlier.
* **Update Model** lists every model (filter by type, search by display name or Model Id). Open a
  row to edit it in place, or delete it; the last enabled chat model can't be deleted.
* **Retrieval settings** (on Ask AI under the folder list, and on Analyze Judgement; one setting for both, remembered in this browser) apply to Ask AI and Analyze
  Judgement:
  * **Chunks pulled per Query** (4–200, default 8): passages sent to the model with a question.
    With a Rank model, more are searched (3× the count, at least 20, at most 300) and the best
    ones are kept.
  * **Rank passages with**: *Similarity only*, or a model whose Model Type is **Rank** (Master →
    Add Model). Cohere (`cohere:rerank-v3.5`, needs `COHERE_API_KEY`) reads the question with each
    passage; a chat model as a Rank model (`google_genai:gemini-2.5-flash-lite`) grades passages in
    batches of 25 with its "Off" thinking level. If ranking fails, the passages keep their search
    order and the answer shows a warning. A Rank model without its key is listed as unavailable.
    Usage is recorded as a `rerank` call: tokens for an LLM ranker, searches for Cohere
    (one search per 100 passages, as Cohere counts them).
  * A Rank model's **Billing** (Add / Update Model) is *Per token* (a chat model grading passages:
    the usual per-1M-token schedule) or *Per search* (Cohere: Price (US$) per "Per searches", e.g.
    $2.00 per 1,000). Cohere must be Per search and the others Per token; only the schedule for the
    chosen billing is saved.
  * **Max Token** (1,000–20,000, default 2,048): the longest answer, capped by the model's
    output limit in its current pricing line. Thinking counts against it on reasoning models.
* **Payment** (every user): one US$ balance for every model, embedding and reranker.
  * **What each AI step costs** lists every enabled model at its actual price (Master → Add /
    Update Model), which ones the user can choose, and which are in use now. Every metered call is
    priced at its model's current rate and taken off the balance: chat and analysis tokens, the
    embedding of questions and documents (if the embedding model is in the master as an Embed
    model; otherwise it isn't counted), and ranking (tokens, or Cohere searches).
  * **Token Usage** (side panel) shows input, output, thinking and total tokens since the log was
    cleared, what was charged, and each step (Answer, Judgement analysis, Rank passages, Query
    embedding, Document embedding) with its model, tokens (thinking in brackets; output includes
    it), cost, time and how long it took. **Your Balance** sits under it and opens Payment.
    Rupee amounts use today's US$→₹ rate from Master → Charges (US$ if none is set); the balance
    itself is kept in US$. Clearing the log doesn't change the balance.
  * **When the balance is $0 or less**, Ask AI, Analyze Judgement, uploads and Embed are refused
    with *Top up under Payment* (402 `insufficient_balance`).
  * **Top up** ($1–$1,000): the service charge and GST from Master → Charges are added, the total
    is converted at that row's rate and paid in rupees through **Razorpay Checkout** (UPI, card,
    net banking, wallet). The server creates the Razorpay order, checks Checkout's signature with
    the key secret against the order it stored, fetches the order, and credits the balance only
    when Razorpay says it is paid. The webhook credits it too if the browser closed first; a
    payment is credited exactly once whichever arrives first.
  * **Payment History** lists each top-up with its breakdown, status and Razorpay ids.
  * **Setup:** set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in
    `backend/.env` (Test Mode keys first). In the Razorpay Dashboard → Webhooks, add
    `https://YOUR-DOMAIN/api/v1/payments/razorpay-webhook` with the events `order.paid`,
    `payment.captured` and `payment.failed`, and the same webhook secret. Without keys, Payment
    shows prices and history but Pay explains that payments aren't set up.
* **Charges** (admins) is a dated schedule of the service charge %, GST % and US$ → ₹ rate added to
  every balance top-up, at the row in effect on the day of payment (India time). Service charge is on
  the top-up, GST on the top-up plus the service charge, each rounded to the cent; the total is charged
  in rupees at that row's rate, and the top-up itself is credited to the balance. Rows whose date has
  come are locked (they may have priced payments): to change the charges, add a row dated today or
  later (Add row suggests tomorrow). Stored in Firestore `app_settings/charges`; the first read seeds
  10 % / 18 % / ₹88 from 2000-01-01 (`DEFAULT_CHARGES` in `backend/app/config.py`). Payment itself is
  still a placeholder, so nothing charges these yet.
* **Thinking Levels** (admins) lists only models with Reasoning Model = Yes. For each one, set the
  *Parameter sent* (the `init_chat_model` argument, e.g. `thinking_level`, `thinking_budget`,
  `reasoning_effort`) and the levels: Order, Level name and Value sent. A value of only digits
  (e.g. `512`, `-1`) is sent as a number, anything else as text. The **Thinking** dropdown in the
  side panel offers exactly these names, in this order, for Ask AI and Analyze Judgement; each
  user's choice is remembered per model in the browser. Background calls (Analyze Judgement's
  part-by-part notes) use the level named by `BACKGROUND_THINKING_LEVEL` (default `Low`, set in `backend/app/config.py`) or the
  model's first level. A model with no levels gets no thinking setting. Seeded: Gemini 2.5 Flash
  Lite `thinking_budget` Off 0 / Low 1024 / Medium 8192 / High 24576; Qwen3 32B
  `reasoning_effort` Off `none` / On `default`.

## Data model

This is a fresh deployment: no data from the Streamlit app is read or converted, so every name
follows the v1.6 naming standard.

| Firestore collection | Document id | Holds |
|---|---|---|
| `cases` | case number as a kebab-case slug (`WP(C) 640/2025` → `wp-c-640-2025`); also the URL segment and the case's folder name | case details (`case_number`, `court`, `short_case_name`, `key_issues`, …) |
| `documents` | `<case_id>__<folder>__<filename>` | what is known about each file: `embedding_status`, `chunk_count`, `hearing_date`, `uploaded_by`, … |
| `users` | Firebase uid | profile and role (set server-side only) |
| `threads` / `turns` | `<user_id>__<case_id>` / client `turn_id` | the assistant conversation, one turn per question and answer |
| `analyses` | random | saved judgement analyses: `user_id`, `case_id`, `judgement_filename`, `model_label`, `text`, `is_cut_off` |
| `models` | registry id (e.g. `gpt-4.1`) | the LLMs: `label`, `model_type` (chat/embedding), `is_reasoning_model`, `provider_model_id` (what `init_chat_model` gets, e.g. `groq:qwen/qwen3-32b`), `is_enabled`, `thinking` (`parameter`, ordered `levels` of name and value, `updated_by`, `updated_at`), and `pricing`: dated lines of US$ per 1M input/output tokens and token limits; the current rate is the latest line already in effect. Seeded with Gemini 2.5 Flash Lite, GPT-4.1 and Qwen3 32B at their published prices; admins add and update models under Master |
| `jobs` | random | background work: status, progress, result, `is_cancel_requested` |
| `usage_summaries` / `calls` | user id / random | token usage per user |

### Case files on disk

Files are kept under `DOCUMENTS_ROOT` (in `backend/.env`; by default the project folder, the
parent of `backend/`):

```
supreme-court/                         one folder per court: Supreme Court, High Court, District Court
  wp-c-640-2025/                       the case id
    documents/
      orders/  previous-judgements/  acts/  affidavit/  writ-petition/
      court-proceedings/  constitution/  judgement/     built in: every case has these
      land-records/                    created with New Folder on the Documents tab
    faiss/<folder>/index.faiss + metadata.json        search indexes, built by the app
```

* **The folder on disk is what counts.** Every `.pdf` and `.txt` file in a case's
  `documents/<folder>/` is listed in the app, with its own filename, whether it was uploaded or
  copied in by hand. Other file types and sub-folders are ignored.
* **Copying files in by hand:** create the case in the app first (that creates its folders), copy
  the files into the right folders, then open **Embed / Manage** and click **Embed pending
  documents**. Until then they show as *Not embedded yet*.
* **New folders:** Documents tab → *New Folder* → *Create*. The name is saved in lowercase with
  hyphens (*Land Records* → `land-records`) and the folder appears after *Judgement*. A folder made
  by hand inside `documents/` appears too, the next time the page loads.
* **Changing a case's court** moves its whole folder, e.g. `supreme-court/wp-c-640-2025` →
  `high-court/wp-c-640-2025`.
* Don't edit `faiss/` by hand. If an index is damaged, delete the folder and use *Re-embed all*.
* The court folders are in `.gitignore`, so case files are never committed.

The Streamlit source that was uploaded contains what look like personal medical reports under
`HighCourt/SMPL/case documents/` (lab-report PDFs filed as ECI, Writ Petition and Acts). They were
not copied into this project; don't copy them into a case folder.

## Security summary

* Firebase ID token verified on every request; email/domain allowlist; roles are assigned
  server-side only.
* No secrets in the client; the Firestore rules deny all client access; case files are served only
  by the API, and every file path is checked to stay inside `DOCUMENTS_ROOT`.
* One error envelope (`code`, `message`, `details`, `request_id`) for every failure; no stack
  traces or provider errors are sent to users.
* Uploads: type allowlist, `%PDF-` magic-byte check, size limits enforced while streaming,
  filenames cleaned server-side (no path parts, safe characters, bounded length).
* LLM endpoints are rate-limited per user (`Retry-After`). Every model call has a timeout, an
  output cap and one retry layer.
* Retrieved and uploaded text is wrapped in `<documents>` and treated as untrusted (the model is
  told not to follow instructions found inside it).
* Security headers on the API and the SPA (strict CSP with no inline scripts or styles, HSTS,
  `nosniff`, `frame-ancestors 'none'`); JSON logs with request ids that never log tokens or
  request bodies.
