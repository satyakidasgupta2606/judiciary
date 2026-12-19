# Assistance to Judges/Lawyers — v2 (React + FastAPI + Firestore)

A rebuild of the Streamlit app as a **FastAPI** backend and a **React + TypeScript + Tailwind v4**
frontend styled with **Material Design 3**. It uses Firebase Auth and Firestore, keeps case files
on the API machine's own disk, and follows the team's *React + FastAPI Coding Standards v1.7* and
*LangChain Coding Standards v1.6*. It starts with an empty database (see [Data model](#data-model)).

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
| Court Proceeding (+ audio recording) | `/cases/:id/proceedings`: upload a PDF, record in the browser (MediaRecorder) or upload an audio file (MP3, M4A, WAV, WebM, OGG; 25 MB), transcribe (Gemini 3.5 Transcribe, else Whisper), review, save |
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
# or, with uv (uses Python 3.11 from .python-version and the pins in pyproject.toml):
#   uv sync   then   uv run uvicorn ...   /   uv run python -m scripts.<name>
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
* **Roster** (top menu, every signed-in user) is a calendar of hearings with **Month** and
  **Day** views (arrows, Today). Clicking a date opens its page (`/roster/YYYY-MM-DD`) to
  schedule a case: **Case No** (a searchable list of the saved cases: type part of the
  number, name, a party or an advocate), **Court No**, **Time**, **Duration** (minutes,
  5–480), **Judges** (from Master → Judges, by name; only the case's court; the star on one makes them the **Lead Judge**, shown first as "(Lead)") and **Causelist
  Type** (Miscellaneous, Regular, Single Judge, Chamber, Review/Curative). Picking the case shows
  its **Court** and active **Petitioner's / Respondent's Advocates** read-only; they are copied
  onto the hearing when it is scheduled (change them on the case). After scheduling, the court
  no, time, bench and cause list stay for the next case. Each hearing can be **rescheduled**: a new hearing is made on the new
  date and time, and the old one is kept in the record (status "rescheduled") but no longer
  shown; the new hearing says "Rescheduled from <date>, <time>" (and the optional reason).
  Each scheduled hearing can be **edited** (pencil icon): Court No, Time on the same date,
  Duration, Judges and Causelist Type; the case stays, and saving takes the case's current court
  and advocates. Hearings can be **deleted**; deleting a rescheduled hearing does not bring its old date back. **Search by Case No** (above the calendar) lists every scheduled hearing of
  one case on any date, earliest first, with each date linking to its day and Reschedule/Delete on
  each (`/roster?case=<case id>`; clear the search to return to the calendar). Judges' names are copied onto the hearing, so they
  stay if a judge is later removed from the master. (Firestore `roster`, API `/api/v1/roster`.)
* **Master → Judges** (admins) holds each judge's **Name** and **Court** (Supreme Court, High
  Court or District Court), both required, plus optional **Date of Birth**, **Date of
  Appointment**, **Date of Retirement**, **About** and a **Chief Justice** checkbox. Dates must
  run in order (appointment and retirement after birth; retirement not before appointment). The
  same name can be added once per court. Rows show the court, "Chief Justice" and the retirement
  date, with edit and delete icons. (Firestore `judges`, API `/api/v1/judges`.)
* **Dates** are typed as **dd/mm/yyyy** everywhere (Judges, Roster's Reschedule, Charges and
  model pricing), whatever the browser's language; the slashes are added as you type, and the
  calendar button opens the browser's date picker. A half-typed or impossible date (31/02/2026)
  is flagged before saving. The API still takes and returns YYYY-MM-DD.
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
* Both are limits, not targets: the splitter keeps whole paragraphs together up to the Chunk
  Size (cutting at a line or space only inside a longer one), and the overlap is counted inside
  the size and carries over whole pieces up to that length. A scrap it would leave on its own —
  under 200 characters (`CHUNK_MIN_CHARS`, or a quarter of the size), like a heading line or a
  signature — is joined to the chunk beside it (a heading to the next, the last scrap to the one
  before), and Markdown dividers (`---`) are dropped, so no chunk wastes a search slot. A joined
  chunk can pass the size by under 200 characters. Applies to documents embedded from now on.
* Rankers see each passage whole (up to 6,000 characters). Cohere bills a passage over 500
  tokens (about 2,000 characters) as several documents, and the app charges it the same way.

Each document row shows its **characters** (the extracted text that is chunked), e.g. "48,210
characters", beside the real chunk count and the Chunk Size it was embedded with on its *Embedded* chip
("Embedded · 5 chunks of 1,677"); there is no estimate (the
splitter breaks at paragraphs and lines, so real chunks run shorter than the chunk size). A saved
summary's row also shows the model and thinking level that wrote it ("By Gemini 3.5 Flash Lite ·
thinking Low"). The character count is kept when a document is embedded; documents embedded before
it was kept are counted once, the first time their folder is listed. Scanned PDFs with no text
layer show 0 characters.

They are remembered in this browser and sent with every upload, recorded hearing, Embed button
and Embed / Manage run; each document's record notes the sizes it was embedded with. Documents
already embedded keep their chunks until embedded again.

## Hearing date, judges and advocates on a court proceeding

Uploading to **Court Proceedings** offers a **Hearing date** (dd/mm/yyyy) and three pickers:
**Judges** (from Master → Judges, those of the case's court; all judges if none match), **For the
petitioner** and **For the respondent** (the case's own advocates for each side). Both sides can be
chosen, as a hearing has both.

**Judges are never read from the document's text** (since Dec 8, 2026: the guesses picked up
reporters' names and titles). They are only chosen here, with the edit icon, or by the Court Room
when a hearing ends, and embedding never changes them. Proceedings uploaded earlier may still
show judges read from their text until they are edited.

The hearing date, chosen, is kept (shown as "22 January 2026"); left empty, it is read from the
text ("22nd Jan 2026", "1st Sept 2025", "22/01/2026" are understood, so the edit dialog can show
it too). The row shows "For the petitioner: …" and "For the respondent: …", and the **edit** icon
on a proceeding opens the same pickers to change them (only the record changes: nothing is
re-embedded or charged). The server refuses judges not in the master and advocates not on that
side of the case.

## Who filed a writ petition or affidavit

Uploading to **Writ Petition** or **Affidavit** (`FILED_BY_CATEGORIES` in `config.py`) offers two
pickers: *Filed by petitioner(s)* and *Filed by respondent(s)*, listing the case's own parties
(its Petitioners and Respondents text split into names: one per line, separated by ";", or
numbered "1. … 2. …"). A document is filed by one side, so choosing names on one side disables
the other until it is cleared; the server refuses both sides, names that aren't that side's
parties, and "filed by" on other folders. It's optional. The document's row then shows
"Filed by petitioners: …", and uploading the same file again replaces it. To change it later,
the **edit** icon on the row opens the same pickers (saving changes only the record: nothing is
re-embedded or charged).

## Embedding progress

While a document embeds, its chip shows how far it has got, e.g. **Embedding… 120/512** (chunks
embedded / chunks in all). The chunks are embedded 25 at a time (`EMBED_PROGRESS_BATCH_SIZE` in
`config.py`), and the count is saved on the document's record after each batch; the page checks
every 2 seconds. The search index is only changed once every chunk is embedded, so if embedding
fails part-way, the document's previous chunks stay searchable. A smaller batch gives finer
progress but more requests to the embedding service.

## Summarize a document

Each document row (Documents and Court Proceedings) has a **summarize** icon. It sends the
document's raw text to the model chosen in Ask AI and shows the summary. **Save** stores it as
"<document> - Summary.txt" in the same folder (headed "Summary of <document> (<model>)"),
embeds it with the Chunking settings so Ask AI can use it, and lists it indented under its
document, marked *Summary* (`summary_of` on its record). The summary row is hidden until the
**Summary** button beside the document's embedding status is clicked (clicking again hides it);
right after Save it is shown. Saving again replaces it. A summary
has no summarize icon of its own; if its original is deleted, it stays as an ordinary document.

Every document, big or small, is written up **section by section** from its raw text (no
retrieval, no chunks): it is split at paragraph breaks into parts of about 22,000 tokens
(`SUMMARY_PART_CHARS` = 88,000 characters, overlapping 2,000; a short document is one part), each
part written up with the model's whole Output Token Limit (its pricing line in Master → Models;
no cap of the app's own, so a dense part is never cut short), all parts at once, joined in order
under "Part n of N" headings with no combining step, and a short overview (up to 1,500 tokens) on
top when there are several parts. There is no Max Token setting and no word count. A
437,743-character writ petition gives 5 parts, each with the model's full output allowance; beyond 4,000,000 characters
(`SUMMARY_MAX_DOCUMENT_CHARS`, about 1,000 pages) the rest is left out. Each call is charged; a
part may take minutes on a slow model (900 s timeout), so on Cloud Run set the request timeout to
at least 15 minutes. The instructions (`SUMMARY_RULES` in `prompts.py`) tell
the model to copy names, provisions, dates and figures exactly (e.g. Rule 21A is not Section 21A),
cover every part of a paper book (petition, annexures, applications), list every judgment relied
on with the point it is cited for, attribute each claim to the party making it, and say that a
filing holds that party's submissions, not findings. **Prompt** in the summary dialog shows each
model call's prompt (document text cut to 100,000 characters for viewing) with Copy prompt. **Save** keeps that prompt with the summary
(`<case>/summary-prompts/<folder>/<summary>.json`, outside the documents folder so it is never
listed; `has_prompt` on its record), and the saved summary's row gets a **Prompt** icon that shows
it (`GET …/documents/{folder}/{summary}/prompt`). Saving again replaces it, and deleting the
summary deletes it. Summaries saved before this have no Prompt icon. Thinking
is set to the model's lowest level, as thinking also uses each part's budget. Each summary is
charged like other AI calls ("Summary" in Token Usage); reopening the same summary in the same
session shows it again without a second charge.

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

## Court Room

**Court Room** (top menu) lists today's hearings where the signed-in user is the **Lead Judge**.
A judge is recognised by the **Email** on their entry in Master → Judges, which must match their
sign-in email; anyone else sees how to be set up. "Today" is India Standard Time
(`COURT_UTC_OFFSET_MINUTES`).

Opening a hearing shows the case number with **Case Details** beside it (petitioners,
respondents, key issues and description), the case name, and the hearing (court, court no, time,
cause list) in bold. Below: the **link to join** with **Copy**; the **Bench** (Lead marked; your
own chip marked "You") and each side's active advocates as rows of chips, turning green with
**Joined <time>** as they join (the Lead Judge counts as joined on opening the hearing here;
the others press **Join** on the hearing page); the hearing's **Conversation**; and the case's **Documents**
(choose folders, all to start; **Open** shows a PDF in a new tab; **Download**).

### The hearing page (`/join/<token>`)

The link opens the hearing page for the **bench and the advocates**. It needs **sign-in**, but
not the app's allowlist: an account is let in only if its email is

* a judge's on this hearing's bench (**Email** on Master → Judges), or
* an advocate's who is active on this case (**Email** on Master → Advocates).

Anyone else, signed in or not, is refused, and the page says which email it saw. The email
must be **verified** (outside local development): a new account is sent a verification email at
sign-up, and the page has **I've verified** and **Send again**. These accounts get only this
page: every other part of the app still needs the allowlist. The link works only on the hearing
day and only while the hearing is still scheduled (a rescheduled hearing gets a new link).

On the page: who you are (e.g. "You are Prashant Bhushan, advocate for the petitioner") and
**Join**; the **Arguments** box; the **Conversation**; and **every document of the case**, the same as the Lead Judge.

### Arguments (dictated and recorded)

**Retrieval settings**: everyone in the hearing has their own. They sit between the
Respondent's Advocates and the Arguments box in the Lead Judge's Court Room view, and above the
Arguments box on each judge's and advocate's hearing page (while the hearing runs). They are the
same settings as Ask AI (Material sent with each question, Chunks pulled per Query,
Similarity/MMR and Variety, Rank passages with, Max Token; remembered in that person's browser).
Each change is saved on the hearing for that person alone (`roster/{id}/retrieval/{user_id}`;
the Lead Judge through `PUT /court-room/hearings/{id}/retrieval`, others through
`PUT /join/{token}/retrieval`), and the AI answers each person's questions with their own
settings, over all of the case's folders, charged to the Lead Judge. Someone who hasn't set them
gets the defaults (a Lead Judge's settings saved on the hearing by an earlier version still
count for the Lead Judge). Each answer notes the settings it used ("12 chunks · MMR, variety
50% · No re-ranking · 48 searched") and any warning (ranking failed, documents without a saved
summary). The material and search code is shared with Ask AI (`app/services/answer_material.py`).
`GET /meta` (the ranges and model choices the panel needs) is open to any signed-in account
with a verified email, so advocates outside the court's allowlist can load it; it holds nothing
private.

Before the conversation, an **Arguments** box for the Lead Judge, the bench and the advocates.
**Human** (dictation) types what you say (English (India) or Hindi) as you speak, and **records your voice**
at the same time (paused when you press Stop, resumed when you dictate again). Check or correct
the words, then **Save argument**: the text and its recording are saved together with who made it
(bench, or which side) and when, and everyone on the hearing sees it, with **Play recording**.

**Calling on an advocate, with a time limit.** In the Lead Judge's Court Room view each
advocate's name is a button. Clicking it opens **Call on <name>** with a **Time limit** (No limit,
2–60 minutes, or Other: up to `FLOOR_TIME_LIMIT_MAX_MINUTES`, 180). Once called on, their chip
shows the time left (red "Time's up" when it runs out), and their own page turns their name by
**Hearing** into a highlighted badge with the same countdown ("· 4:59 left"; red with "Time's up ·
1:05 over" after; screen readers are told). Clicking the name again shows their time, with
**+2 / +5 / +10 min** (added to what is left, or from now once it's up; with no limit yet, a
limit from now) and **End the call**. Calling on someone else ends the current call. Nothing is
cut off when the time is up. `PUT /court-room/hearings/{id}/floor` with `{name,
time_limit_minutes}`, `{name, add_minutes}` or `{name: null}`; saved on the hearing (`floor`:
name, side, called_at, time_limit_minutes, ends_at) and pushed to everyone at once. The countdown
runs in each browser from `ends_at`.

**Live words.** From the moment an advocate presses **Human** until they save the argument,
their words so far (including the ones still being recognised) go to the server about once a
second (`PUT /join/{token}/speaking`) and are pushed to everyone else in the hearing: a pop-up at
the bottom right, "Kapil Sibal is speaking… · for the petitioner", with the words growing and a
button to hide them. Saving the argument (or emptying the box) ends it; the argument then
appears as usual. Nothing is stored: the hub keeps the latest words in memory so a page opened
mid-speech sees them, and drops them after `SPEAKING_STALE_SECONDS` without an update. The
"may this person speak" check is reused for `SPEAKING_CHECK_SECONDS`, so a long dictation
doesn't read Firestore every second.

**AI** (beside it, with **Argue with**: the enabled chat models, remembered in the browser) makes
your next submission for you and adds it at once, marked **By AI · <model>**: for an advocate,
their side's argument; for a judge, the bench's questions and observations (it never decides the
case). It reads the case's documents with your own Retrieval settings (your Max Token is its
length) and the arguments so far (the latest `AI_ARGUMENT_TRANSCRIPT_MAX_CHARS`), answers the
latest points, and cites the documents by number (listed under it as "Cites: …"). Everyone sees
"The AI is arguing for <name>…" at once, then the text, by push; if it fails, the reason shows
instead. `POST /join/{token}/arguments/ai` with `{id, model_id}`; charged to the Lead Judge.
Saved like any argument; in the merged record it is marked `[made by AI: <model>]`, and failed
ones are left out. Prompt: `COURT_ARGUE_SYSTEM_PROMPT` / `COURT_ARGUE_DUTIES` in
`app/llm/prompts.py`.
**Prompt** and **Passage** (right of **Save argument**) show what the AI was given for the last
AI argument made from this browser in this hearing (remembered per hearing in the browser): the
prompt part by part with **Copy all**, and every passage the search found with its scores and
its [n] if sent, the same dialogs as Ask AI's. Kept for each AI argument
(`roster/{id}/argument_prompts|argument_passages/{argument_id}`); only the one who pressed AI and
the Lead Judge may read them (`GET /join/{token}/arguments/{id}/prompt|passages`; others 403).

**Kept temporarily, merged at the end.** While the hearing is on, each argument is kept on its own:

- Firestore: `roster/{hearing_id}/arguments/{id}` (text, speaker, side, time, and the paths below).
- Storage, under the case, by hearing and speaker:
  `…/court-room/<case no> <date> <HH.MM> Court <no>/<Name> (Bench|Petitioner|Respondent)/<HH.MM.SS> <id>.txt`
  and the recording beside it (`.webm`, or `.m4a` from Safari), at most `ARGUMENT_AUDIO_MAX_BYTES`.

When the **Lead Judge** presses **End hearing** (in the Court Room pop-up, after a confirmation),
all arguments are merged **in time order** into one record in the case's **Court Proceedings**
folder, "Court Room arguments <date> <HH.MM> Court <no>.txt", indexed so Ask AI and the
conversation can use it (charged to the Lead Judge). After that the box closes for everyone
("Hearing ended at …"), no more arguments are taken (409 `hearing_ended`), and ending again is
refused. The individual texts and recordings stay where they are, as the hearing's source record.
The record is headed with "Dated: <date>" and "Judges: <bench>", and the judges and date are also
saved on its document record, so Court Proceedings shows them. Records saved before Dec 8, 2026
show "Judges: —"; fill them in once with `python -m scripts.backfill_court_room_records --apply`
(a dry run without `--apply` shows what it would do).

Dictation uses the browser's built-in speech recognition (Chrome, Edge, Safari; not Firefox,
where the box takes typing only, saved without a recording). In Chrome and Edge the speech is
recognised by the browser maker's online service, so it needs a connection and the audio leaves
the device for that; the recording itself goes only to this app's storage.

### Ask about the case: the bench's questions (replaces the AI conversation)

Two windows side by side: **Human judges** (a judge's own question or comment, dictated or
typed) and **AI judge** (a judge presses **AI**, with **Ask with**: the AI puts the bench's next
question at once, from the case's documents with that judge's Retrieval settings and the hearing
so far, marked "AI judge · <model>"; charged to the Lead Judge; `COURT_BENCH_QUESTION_SYSTEM_PROMPT`).
Under them, for judges only, the same row as Arguments: **To** (all counsel, or one advocate),
the text box, **Human** / Dictate with, **AI** / Ask with, **Ask**.

Advocates reply, **one at a time**: under each question open to them, **Reply** takes the turn
(the first to press it); everyone sees "Mr. A is replying · 4:59 left" and the others' Reply waits.
A question for one advocate can only be answered by them. The one replying gets **Your reply**
with Human (dictate/type) and **AI** (**Draft with**: the AI drafts the reply into the box to edit
before sending; `COURT_REPLY_SYSTEM_PROMPT`), **Send reply**, and **Give up turn**. Sending (or
giving up) frees the turn for the next advocate; an unused turn ends by itself after
`REPLY_TURN_MAX_MINUTES` (10). Several advocates can reply to one question, one after another.

Stored in `roster/{id}/bench/{item_id}` (kind question/reply, pane human/ai, to_name,
question_id, replying {name, user_id, started_at, ends_at}); pushed as `{"type": "bench"}`.
`app/services/bench.py`; routes under `/join/{token}/bench…`. The AI judge's prompt and
passages are kept like an AI argument's. The AI also reads these questions and replies when it
argues for an advocate.

### Order (judges) and the record

Judges don't argue: they see the advocates' **Arguments** (read-only) and write the **Order**
below it: Human (dictated, recorded, or typed) or **AI** (**Draft with**: the AI drafts today's
order from the case's documents, the arguments and the bench's questions and replies into the box
to edit, then **Save order**; `POST /join/{token}/order/draft`; `COURT_ORDER_SYSTEM_PROMPT`).
A judge pressing AI in Arguments is refused (`judges_do_not_argue`). When the Lead Judge ends the
hearing, the record has three parts: **ARGUMENTS** (the advocates'), **QUESTIONS FROM THE BENCH**
(each with its replies), and **ORDER** (what the judges saved).

### The AI conversation (no longer shown)

The earlier AI conversation is no longer on the pages; its endpoints remain for old hearings.
One shared thread per hearing, seen by the Lead Judge in Court Room and by everyone on the
hearing page (refreshed every 3 seconds). Each message is a question to the AI, which answers
from the case's documents (all folders) with numbered sources, and **remembers every earlier
turn of the hearing**: the whole conversation is sent each time, never trimmed (past
`COURT_CHAT_HISTORY_MAX_TOKENS` it stops taking questions rather than forget). It uses its own
prompt: an impartial assistant to the court that stays neutral between the parties and drafts a
formal order only when a judge asks. It uses the default chat model. **All its AI usage is
charged to the Lead Judge's account**, recorded when they open the hearing in Court Room (the
AI waits until they have). Stored at `roster/{hearing_id}/messages`.


**Push, not polling.** An open hearing page (the Lead Judge's Court Room window and every
judge's or advocate's join page) keeps one stream open to the server, `GET
/join/{token}/events` (Server-Sent Events, `app/services/hearing_events.py`). Who you are is
checked once when it opens; after that, every change is pushed to everyone the moment it
happens and written straight into the page: a question (shown as "answering") and its answer,
an argument, someone joining (names turn green), the hearing ending. Nothing is re-read from
Firestore to show it, so an open page costs no reads while nothing happens (it used to ask
every 3–10 seconds, each time reading the judges, lawyers and every message). Firestore still
stores the hearing (it is the record, and pages load it once when opened). A dropped
connection reconnects by itself (after 2 s, then up to 30 s) and reloads the hearing once.
The streams live in the API process's memory, so all of a hearing's browsers must reach the
same process: one uvicorn worker (as the Dockerfile runs it) and one Cloud Run instance
(`--max-instances 1`); several instances would need a shared channel such as Redis or Pub/Sub.
When the server is told to stop (Ctrl+C, a `--reload` after a code change, or Cloud Run
stopping it), every open stream ends within a second (`app/infra/shutdown.py`) so the server
doesn't sit on "Waiting for connections to close"; the pages reconnect to the new server.

### Live audio/video and the AI advocate's voice

**Join audio and video** on a hearing page connects each browser straight to each other one
(WebRTC, `useLiveRoom.ts`); the server only passes their connection messages along the push stream
above (`app/services/hearing_rtc.py`, `POST /join/{token}/rtc/...`) and keeps, in memory, who is on.
Sound and pictures never pass through the server, so they cost nothing. Anyone can turn their own
microphone or camera off; up to 12 people per hearing (`RTC_MAX_PEERS`). Browsers find each other
with Google's free STUN servers, which work on most networks; on networks that block that (some
offices, courts and mobile networks) set a TURN relay with `RTC_TURN_URLS`, `RTC_TURN_USERNAME`
and `RTC_TURN_CREDENTIAL` (see `backend/.env.example`).

With a **Live Voice** model enabled (Master -> Models, e.g. `google_genai:gemini-live-1`), the AI
advocate's words (AI arguments and AI answers to the bench) are read aloud by Gemini Live as they
are written (`app/services/advocate_voice.py`) and pushed to everyone in half-second pieces; an AI
argument keeps the audio as its recording. While it speaks, everyone sees the advocate's photo
(Master -> Advocates -> Photo), gently animated with the voice and always marked "AI speaking
for …": it is never made into a video of them. The voice is charged to the Lead Judge.

**Signed-in tokens.** A Firebase ID token that has been verified is remembered for up to 5
minutes (never past its own expiry; `VERIFIED_TOKEN_CACHE_SECONDS`), so the many requests a page
makes don't each verify it again. That stops the harmless urllib3 warning "Connection pool is
full, discarding connection: www.googleapis.com", which came from many verifications at once.

## Ask AI: the prompt behind an answer

Each saved answer has a **Prompt** button (left of Save as PDF) that shows exactly what was sent
to the model, part by part: the instructions, then the case details, the retrieved passages and
the question, with character counts and
**Copy all**. The prompt is stored beside the answer (`threads/{id}/prompts/{turn_id}`, cut at
300,000 characters if ever longer) and deleted with it. It is kept for questions asked from this
version on; older answers show the button disabled.

## Upload, clean, embed

Three separate steps, each a click:

1. **Upload** (Documents → choose one or several PDFs → Upload). Nothing else happens: the PDF
   is saved with **Cleaning not done** and **Not embedded yet**. Uploading the same name again
   replaces it (and its chunks) and starts over.
2. **Clean** — the scanner icon on the row (`POST .../documents/{folder}/{file}/cleaning`, a
   background job; "Cleaning… n/N pages"). Every page is checked (`app/rag/pages.py`): a page
   needs cleaning if it is scanned or photographed (pictures cover half of it or more), has notes
   written on it (pen ink, typed notes, stamps), has almost no text but something drawn on it
   (handwriting, text drawn as shapes), or its text is garbled (mostly symbols, or Hindi typed in
   an old non-Unicode font such as Kruti Dev). A page with almost no text and nothing drawn is
   blank: nothing to clean.
   * **No page needs it → Cleaning not required.** No copy is made; the original is embedded.
   * **Some do → Cleaned.** The Read Pages model chosen under **Chunking settings → Read pages
     with** (Master → Models; several can be enabled) writes those pages out, and a copy of the
     PDF is saved with **only those pages replaced** (same page size, headed "Page n: written out
     from the page's image by <model>"; Indian scripts drawn with the bundled Noto fonts, SIL
     Open Font License). Every other page is the original page, untouched. The row says "Pages
     2–4 of 93 cleaned by <model>"; the PDF icon beside Download gives the cleaned copy, and
     Download still gives the original.
   * A page the model returns nothing for (e.g. RECITATION) is tried once more, then kept as it
     is in the copy; the row names it, and cleaning again retries only those pages. Pages already
     read by the same model are never read (or charged) twice — also after a cleaning that
     stopped part-way or a server restart. Another model reads them afresh.
   * Cleaning that changes the text takes the document out of the index ("Not embedded yet").
   * Charged per page read, like before. Needs `fpdf2` and `uharfbuzz` on the server; without
     them the scanner icon says what to install.
3. **Embed** — enabled only once cleaning is done: *Cleaned* embeds the cleaned copy's text,
   *Cleaning not required* the original's. *Cleaning not done* can't be embedded ("Clean it first:
   the scanner icon"); Embed / Manage counts these as **Not cleaned** and leaves them out, even
   when re-embedding everything.

The summary, Ask AI and Analyze Judgement use the cleaned text once a PDF is cleaned. Transcripts,
saved summaries and Court Room arguments are text the app made itself: they need no cleaning and
are embedded as before. Documents uploaded before this change show *Cleaning not done*; their
existing chunks stay searchable, but they must be cleaned before they can be embedded again.

## When embedding fails part-way: resume

An embed that stops part-way (rate limit, network, timeout, server restart) carries on from
where it stopped when you click **Embed** again:

- **Pages read** are saved to `<file>.pages.json` after every batch of 8, so the next run reads
  only the pages that weren't reached.
- **Chunk vectors** are saved after every batch (`EMBED_PROGRESS_BATCH_SIZE`) to
  `<case>/index/<folder>/in-progress/<hash>.npz`. The next run checks that the Embed model and
  the chunks are the same and embeds only the remaining chunks. If either changed (a new
  model, chunk size or file), it starts over. The checkpoint is deleted once the index is
  saved, and when the document is deleted.
- **Charges**: each run is charged for what it embedded, including a run that failed, so
  nothing is charged twice.

The row shows the error with "Embed again to carry on from where it stopped".

**Rate limits while cleaning.** Pages are read `READ_PAGES_CONCURRENCY` (8) at a time. When the
Read Pages model answers "too many requests" (429, e.g. Gemini's free tier of about 15 requests a
minute), that page waits (Google's suggested delay, else 15 s doubling to 60 s) and is read
again, up to `READ_PAGES_RATE_LIMIT_ATTEMPTS` times, and the rest of the document is read one
page at a time. A daily quota (`…PerDay…`) isn't waited for: the cleaning stops with "has used
up its daily Google quota … resets at midnight US Pacific time". Either way every page read
before the stop is kept (also the others in the same batch), and the error says how many, so
clicking the scanner icon again reads only the rest.

## When a model call fails

Every model call (chat in Ask AI and the Court Room, Analyze Judgement, Summarize, Rank,
Embed, Transcribe, live dictation) reports which model failed and what to do
(`app/llm/errors.py`, `describe_model_error`):

| Provider answer | Message (example) |
|---|---|
| 404, retired / wrong id | *Gemini 2.5 Flash Lite is no longer available from Google, or its Model Id is wrong — update its Model Id in Master → Models. (Google says: …)* |
| 401 / 403 | *Google refused GOOGLE_API_KEY for … : check the key on the server.* |
| 429 | *… is over its Google rate limit or quota. Wait a minute and try again …* |
| other 4xx | *Google rejected the request to … (400): check its settings under Master (Model Id, Thinking Levels).* |
| 5xx, timeout | *Google had an error with … / … didn't respond. Try again.* |

A failed Rank model doesn't stop the answer: passages keep their search order, and the reason
shows under the answer's sources and at the top of **Passages**. The full error is in the
server log.

## Transcription: Gemini 3.5 Transcribe

Two model types in **Master → Models**, Google only, one of each enabled. Both think (Reasoning
Model *Yes*; their thinking tokens are charged as output, as Google bills them):

| Model Type | Model Id | Used by | Charged to |
|---|---|---|---|
| **Transcribe** | `google_genai:gemini-3.5-transcribe` | Court Proceedings → Record a hearing → Transcribe recording | the user |
| **Live Transcribe** | `google_genai:gemini-3.5-transcribe-live` | Court Room → Arguments → Dictate with … | the Lead Judge |

Price them per 1M tokens like any model (Google counts 25 tokens per second of audio; check
Google's pricing page on the day). Usage shows them as *Transcription* and *Live dictation*.

- **Transcribe recording:** with a Transcribe model enabled, **Label who spoke** (on by default)
  writes "Speaker 1: …" paragraphs; switched off, it writes one block with the case's advocates,
  short name and parties sent as vocabulary so they're spelled right (Google can't do both at
  once). With none enabled, OpenAI Whisper is used, as before, and not charged.
- **Live dictation:** with a Live Transcribe model enabled, the Arguments box offers **Dictate
  with: The browser (free) / <model> (charged)** (remembered per browser). The browser streams
  16 kHz PCM (`public/pcm-worklet.js`) over a WebSocket to `/api/v1/join/{token}/live-dictation`;
  the server signs it in (first message), checks the hearing, forwards the audio to Gemini with
  the bench, advocates and parties as vocabulary, sends the words back as they come, and charges
  the audio it actually received. Google ends a live session at 10 minutes, so a long dictation
  quietly continues in a new one; one dictation stops at 30 minutes. The voice is still recorded
  with the argument as before. Behind a proxy, WebSockets must be allowed (Cloud Run allows them;
  `vite.config.ts` proxies them in development).
- Languages: Indian English and Hindi (`TRANSCRIBE_LANGUAGE_CODES`), switching mid-sentence is
  fine. Settings are in `config.py` under *Uploads and transcription*.

## Ask AI: the passages behind an answer

**Passages** (left of Prompt) lists every passage the search found for that answer, in search
order: its document, **Similarity** (cosine similarity to the question, 1 = same meaning),
**MMR pick** (the order MMR chose it in; shown when Search is MMR), **Rank** (the reranker's
relevance score; shown when a rank model was used) and **Sent** (its `[n]` in the answer, or —
if it wasn't sent). Sent rows are highlighted; **Sent only** hides the rest; click a row to read
the passage. With no MMR and no rank model the search fetches only the N passages it sends, so
that's all there is to list; when everything was sent the list is the documents sent.

They are stored beside the answer (`threads/{id}/passages/{turn_id}`, at most
`TURN_PASSAGES_MAX_COUNT = 400` passages, each cut to `TURN_PASSAGE_MAX_CHARS = 2,000`) and
deleted with it. Kept for questions asked from this version on; older answers show the button
disabled.

Earlier questions and answers are **not** sent with a new question (`CHAT_HISTORY_MAX_TURNS = 0`
in `config.py`): each question is answered on its own, so a follow-up should name what it refers
to. Set it to e.g. 50 (within `CHAT_HISTORY_MAX_TOKENS`) to send them again as history.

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
  * **Material sent with each question** (Ask AI). "Material" is the full text of every document
    in the folders ticked for the question; a line under the folder picker shows its size and
    what will happen ("Material: 19,893 characters in 1 document — sending everything, chosen
    automatically as it's under 25,000.").
    * *Automatic (recommended)*: sends everything when the material is at most 25,000 characters
      (`SEND_ALL_UNDER_CHARS`), otherwise searches. Each document's character count is kept on its
      record, so deciding reads no files; a document of unknown size means search.
    * *Always search for the relevant parts*: the search below (chunks, Similarity/MMR, re-ranker).
      Keeps costs down on long material; the search can miss a passage the answer needed.
    * *Always search for the relevant parts from Summary*: the same search, but only in the
      documents' saved summaries ("<file> - Summary.txt", made with Summarize → Save). Good for
      broad questions across many documents, since a summary's chunks carry the gist of a whole
      document. Documents without a saved summary aren't searched; the line under the folder
      picker counts them ("searching 12 saved summaries…; 66 without one won't be searched") and
      the answer warns with their names. With no saved summary in the chosen folders the question
      is refused with a message. Details a summary left out can't be found this way.
    * *Send whole documents, no search (one folder, in groups)*: for broad questions ("what are
      the chances of the writ petition?") that a passage search can't answer. Choose **one**
      folder and, under **Send**, *Cleaned documents* (each document's cleaned text, or the
      original's when no page needed cleaning; PDFs not cleaned yet are left out and named) or
      *Saved summaries*. Nothing is embedded or searched: the documents are packed in order into
      groups of up to 100,000 characters (`DOCUMENTS_GROUP_CHARS`; a longer document is cut at
      paragraph breaks into labelled parts), and the model reads them group after group
      (`app/services/group_answer.py`): from the first group it writes a draft answer, and each
      later group gets the question, the group and the answer so far, and revises it; the last
      writes the final answer, streamed. Each document is cited [n] throughout. No Max Token:
      each call may write the model's whole Output Token Limit. Progress shows "Reading group 3
      of 35…". Every group is a model call, one after another, so a 3,500,000-character folder
      (35 groups) takes many minutes and costs roughly its ~870,000 input tokens plus a draft per
      group; the saved summaries are far fewer groups. At most 60 groups (`DOCUMENTS_MAX_GROUPS`).
      **Caching:** each group's prompt starts with fixed instructions, the case details and the
      group's documents, and only then the question and the answer so far, so the start of every
      call is the same from one question to the next. OpenAI and Gemini cache such repeated
      prompt starts automatically and bill the cached part at a lower rate; the answer records
      how many input tokens were read from the cache ("… · 600,000 of 900,000 input tokens
      cached"). The app's own charges still count them at the full input rate. The Court Room
      doesn't offer this option (a hearing's set to it searches instead, with a note).
    (*Always send everything* was dropped; a browser that had it chosen falls back to Automatic.
    Automatic still sends small material whole, up to `SEND_ALL_MAX_CHARS`.)
    Each answer records which was used ("Sent everything, chosen automatically: 19,893 characters",
    "Searched 12 saved summaries · 20 chunks · …").
  * **Chunks pulled per Query** (4–200, default 8): passages sent to the model with a question,
    in total across the selected folders (not per folder). With a Rank model, more are searched
    (3× the count, at least 20, at most 300) and the best ones are kept.
  * **Search** (Ask AI): *Similarity* takes the chunks closest to the question (cosine similarity
    on the FAISS vectors). *MMR* (maximal marginal relevance, as LangChain's `search_type="mmr"`)
    searches a wider pool (4× the count, at least 20, at most 400), then picks chunks one at a time
    that are close to the question but unlike those already picked, so a broad question ("how could
    the petitioners have argued better?") draws on more documents instead of near-repeats.
    **Variety** (0–100, default 50) is LangChain's `lambda_mult` as 1 − variety/100: 0 behaves like
    Similarity, higher values spread wider. MMR uses the stored vectors, so it costs nothing extra;
    with a Rank model as well, MMR picks the varied pool the Rank model then chooses from.
    Analyze Judgement and the Court Room conversation use Similarity.
  * **How the sizes are worked out** (LangChain §5.11 "Retrieval settings"): N is the chunk
    count, clamped on the server to `CHUNK_COUNT_RANGE`. Every pool comes from one function,
    `pool_size(N, multiplier, minimum, maximum) = max(N, min(maximum, max(minimum, N × multiplier)))`
    in `backend/app/rag/retrieval.py`, with the numbers in `config.py`: `RERANK_FETCH_*` (3×, 20,
    300) for a reranker's pool and `MMR_FETCH_*` (4×, 20, 400) for MMR's. Search types are
    `RETRIEVAL_SEARCH_TYPES`; any other is refused with 422. Example: 12 chunks with a reranker
    fetches 36; with MMR as well, MMR picks 36 varied passages from 144, and the reranker keeps 12.
  * **Each answer records its settings**: chunks, search type, variety, reranker and pool sizes
    are saved with the answer and shown under it ("8 chunks · MMR, variety 65% · No re-ranking ·
    32 searched"), so answers can be compared and repeated. Answers from before Dec 2026 have none.
  * **Rank passages with**: *No re-ranking*, or a model whose Model Type is **Rank** (Master →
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
