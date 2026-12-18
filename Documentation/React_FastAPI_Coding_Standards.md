# React + FastAPI Coding Standards

**Version:** 1.6  
**Scope:** React 18+/19 (TypeScript) frontends styled with Tailwind CSS v4 to Material Design 3 + FastAPI (Python 3.11+). Version-specific features: `Depends(scope=...)` needs FastAPI ≥ 0.121; `Depends(max_concurrency=...)` is newer still — check the release notes for your pinned version before using it.  
**Audience:** Full-stack teams shipping production web apps

---

## Contents

- [0. Shared Philosophy](#0-shared-philosophy)
  - [0.1 Full-stack checklist (quick map)](#01-full-stack-checklist-quick-map)
  - [0.2 Naming conventions](#02-naming-conventions)

**[Part A — React Frontend](#part-a--react-frontend)**

- [1. React Core Philosophy](#1-react-core-philosophy)
  - [1.1 Frontend checklist](#11-frontend-checklist)
- [2. Components](#2-components)
  - [2.1 Lists and keys](#21-lists-and-keys)
  - [2.2 Project structure (feature-oriented)](#22-project-structure-feature-oriented)
- [3. TypeScript, State, Hooks, Data](#3-typescript-state-hooks-data)
  - [3.1 TypeScript baseline](#31-typescript-baseline)
  - [3.2 State decision guide](#32-state-decision-guide)
  - [3.3 Hooks](#33-hooks)
  - [3.4 Data fetching against FastAPI](#34-data-fetching-against-fastapi)
  - [3.5 Forms, a11y, security (frontend)](#35-forms-a11y-security-frontend)
  - [3.6 Testing (frontend)](#36-testing-frontend)
  - [3.7 Error boundaries](#37-error-boundaries)
  - [3.8 Auth tokens on the client](#38-auth-tokens-on-the-client)
  - [3.9 Styling with Tailwind CSS (v4)](#39-styling-with-tailwind-css-v4)
  - [3.10 Material Design 3 (on Tailwind)](#310-material-design-3-on-tailwind)

**[Part B — FastAPI Backend](#part-b--fastapi-backend)**

- [4. FastAPI Core Philosophy](#4-fastapi-core-philosophy)
- [5. Project Structure](#5-project-structure)
- [6. App Factory and Settings](#6-app-factory-and-settings)
- [7. Schemas (Pydantic v2)](#7-schemas-pydantic-v2)
- [8. Dependencies and Auth](#8-dependencies-and-auth)
  - [8.1 Dependency Injection patterns](#81-dependency-injection-patterns)
  - [8.2 Dependency **scope** (yield teardown timing)](#82-dependency-scope-yield-teardown-timing)
- [9. Async and I/O Rules](#9-async-and-io-rules)
  - [9.1 Outbound HTTP](#91-outbound-http)
- [10. Routing and HTTP Semantics](#10-routing-and-http-semantics)
  - [10.1 Pagination](#101-pagination)
  - [10.2 Idempotency (payments and other non-repeatable POSTs)](#102-idempotency-payments-and-other-non-repeatable-posts)
- [11. Security (backend)](#11-security-backend)
  - [11.1 CSRF (cookie auth only)](#111-csrf-cookie-auth-only)
  - [11.2 Security headers](#112-security-headers)
  - [11.3 Uploads](#113-uploads)
- [12. API Contract with React](#12-api-contract-with-react)
  - [12.1 Error envelope](#121-error-envelope)
  - [12.2 Types alignment](#122-types-alignment)
  - [12.3 React ↔ FastAPI end to end](#123-react--fastapi-end-to-end)
- [13. Streaming (SSE) — React ↔ FastAPI](#13-streaming-sse--react--fastapi)
  - [13.1 Long-running work as jobs](#131-long-running-work-as-jobs)
- [14. Testing](#14-testing)
- [15. Deployment and Ops](#15-deployment-and-ops)
  - [15.1 Request ids and structured logs](#151-request-ids-and-structured-logs)
  - [15.2 CI tooling](#152-ci-tooling)
- [16. Monorepo Layout (optional)](#16-monorepo-layout-optional)
- [17. Anti-Patterns](#17-anti-patterns)
- [18. PR / Merge Checklist](#18-pr--merge-checklist)
- [19. Quick Reference](#19-quick-reference)
- [20. FastAPI Dependency Injection Internals](#20-fastapi-dependency-injection-internals)
  - [20.1 Two phases](#201-two-phases)
  - [20.2 Registration: the Dependant tree](#202-registration-the-dependant-tree)
  - [20.3 Resolution: solve_dependencies](#203-resolution-solve_dependencies)
  - [20.4 Three exit stacks (lifetime)](#204-three-exit-stacks-lifetime)
  - [20.5 Cache and use_cache](#205-cache-and-use_cache)
  - [20.6 Sync vs async call path](#206-sync-vs-async-call-path)
  - [20.7 Overrides](#207-overrides)
  - [20.8 OpenAPI coupling](#208-openapi-coupling)
  - [20.9 End-to-end timeline](#209-end-to-end-timeline)
  - [20.10 Production rules (internals → practice)](#2010-production-rules-internals--practice)
  - [20.11 One-sentence model](#2011-one-sentence-model)
- [21. Team Addenda and Existing Code](#21-team-addenda-and-existing-code)

---

## 0. Shared Philosophy

1. **Contract-first** — API shapes (Pydantic ↔ TypeScript) are the source of truth between UI and server.
2. **Secrets stay on the server** — React never holds provider keys, DB URLs, or service-account material.
3. **Thin UI, explicit API** — Business rules and authorization live in FastAPI (or domain services it calls).
4. **Typed end-to-end** — Strict TypeScript + Pydantic v2; validate at the boundary.
5. **Fail safely** — Structured errors on the API; accessible error UI on the client.
6. **Async all the way** — No blocking I/O on the event loop; no blocking work in React render.
7. **Observable** — Request ids, structured logs, and client-visible error codes that match.

### 0.1 Full-stack checklist (quick map)

| # | Practice | Section |
|---|----------|---------|
| 1 | Shared error envelope + stable `code` strings | §12 |
| 2 | Naming: `snake_case` JSON end to end; per-language conventions | §0.2 |
| 3 | Auth: Bearer/JWT or httpOnly cookie (+ CSRF); verify on every protected route | §3.8, §8, §11 |
| 4 | CORS explicit allowlist in non-dev | §6 |
| 5 | React Query (or equivalent) for server state; not ad-hoc fetch soup | §3.4 |
| 6 | Pydantic models for all public request/response bodies | §7 |
| 7 | Dependency injection for DB, settings, current user | §8 |
| 8 | No blocking calls in `async def` routes (blocking libraries → plain `def` or `to_thread`) | §9 |
| 9 | Streaming: SSE typed JSON frames, disconnect handling, client buffer | §13 |
| 10 | Long-running work as jobs (start → poll/stream → cancel) | §13.1 |
| 11 | OpenAPI as living contract; generate or hand-sync TS types | §12.2 |
| 12 | One path per call: component → hook → api module → client → route → service → repository | §12.3 |
| 13 | Request id in logs and error bodies; JSON logs | §15.1 |
| 14 | Separate deployables; env per stage; `$PORT` on Cloud Run | §15 |

### 0.2 Naming conventions

Names are shared across both stacks, so they are set once here. **One rule decides most of it: JSON field names are `snake_case` end to end.** Pydantic fields, the OpenAPI schema, the generated TypeScript types (§12.2) and the JSON on the wire all use the same names, so there is no conversion layer to maintain or get wrong. Plain TypeScript variables and functions are still `camelCase`.

#### 0.2.1 Python / FastAPI

| Thing | Convention | Example |
|-------|------------|---------|
| Packages, modules, files | `snake_case`, short nouns | `services/orders.py`, `core/lecture_index.py` |
| Functions, methods, variables | `snake_case`; functions start with a verb | `list_orders()`, `build_lesson()`, `user_id` |
| Booleans | `is_` / `has_` / `can_` / `should_` | `is_admin`, `has_audio` |
| Classes | `PascalCase` nouns | `OrderService`, `OrderRepository` |
| Pydantic schemas | `<Entity><Purpose>` | `OrderCreate`, `OrderUpdate`, `OrderRead`, `Page[OrderRead]` |
| Exceptions | `PascalCase`, ending in `Error` | `InsufficientBalanceError` |
| Constants and settings | `UPPER_SNAKE_CASE`, with a unit in the name where there is one | `CALL_MAX_TOKENS`, `IDLE_EXPIRY_SECONDS`, `BOOK_CONTEXT_CHARS` |
| Private helpers | leading underscore | `_build_round_prompt()` |
| Dependencies | `get_<thing>` / `require_<rule>` | `get_db`, `get_current_user`, `require_admin` |
| `Annotated` dependency aliases | `PascalCase` | `CurrentUser`, `DbSession`, `Paging` |
| Route functions | `<verb>_<noun>`, matching the HTTP action | `list_orders`, `get_order`, `create_order`, `cancel_job` |
| Router tags | plural resource name | `tags=["orders"]` |

#### 0.2.2 HTTP API

| Thing | Convention | Example |
|-------|------------|---------|
| Paths | lowercase, **plural nouns**, `kebab-case` for multi-word | `/api/v1/orders`, `/api/v1/order-items` |
| Ids in paths | `{<entity>_id}` | `/orders/{order_id}` |
| Actions that aren't CRUD | `POST` to a verb sub-resource | `POST /jobs/{job_id}/cancel` |
| Query parameters | `snake_case` | `?limit=20&cursor=…&book_id=…` |
| JSON fields | `snake_case` | `created_at`, `next_cursor`, `request_id` |
| Custom headers | `Title-Case`; standard names where they exist | `Idempotency-Key`, `X-Request-ID` |
| Error codes (§12.1) | `snake_case`, stable once published | `insufficient_balance`, `validation_error` |
| Timestamps | `<event>_at`, ISO 8601 in UTC | `"created_at": "2026-11-26T16:02:11Z"` |
| Dates without time | `<event>_on` or `<thing>_date` | `effective_date` |
| Money | amount + currency, or the currency in the name | `amount_minor` + `currency`, or `cost_usd` |
| Durations / sizes | unit in the name | `audio_seconds`, `max_bytes` |

#### 0.2.3 TypeScript / React

| Thing | Convention | Example |
|-------|------------|---------|
| Folders | `kebab-case` | `features/saved-queries/` |
| Component files and components | `PascalCase`, one component per file, same name | `OrdersPanel.tsx` → `export function OrdersPanel` |
| Other modules | `camelCase` | `api.ts`, `hooks.ts`, `cn.ts`, `uploadFile.ts` |
| Hooks | `use` + `PascalCase` | `useOrders`, `useCreateOrder` |
| Variables, functions | `camelCase`; functions start with a verb | `selectedBooks`, `fetchBlob()` |
| Booleans | `is` / `has` / `can` / `should` | `isPending`, `hasNextPage`, `canEdit` |
| Event props / handlers | props `on<Event>`, handlers `handle<Event>` | `onSubmit={handleSubmit}` |
| Types | `PascalCase`, no `I` prefix | `Order`, `OrderCreate`, `ButtonProps` |
| Fixed sets of values | union of string literals (not `enum`) | `type Mode = "end" \| "count" \| "manual"` |
| Module-level constants | `UPPER_SNAKE_CASE` | `MAX_UPLOAD_BYTES` |
| Query keys | `<entity>Keys` | `orderKeys.all`, `orderKeys.detail(id)` |
| Feature api objects | `<feature>Api` | `ordersApi.list()` |
| Fields from the API | keep `snake_case` as generated | `order.created_at` (don't rename to `createdAt`) |

#### 0.2.4 Styles (Tailwind / Material Design 3)

| Thing | Convention | Example |
|-------|------------|---------|
| Design tokens | `kebab-case`, named by **role**, not by colour or size | `--color-primary`, `--color-on-surface`, `--text-title-large` |
| Raw M3 scheme values | `--md-<role>` | `--md-primary` |
| Custom utilities | `kebab-case` | `state-layer` |
| Component variants | the M3 / product meaning | `variant: "filled" \| "tonal" \| "outlined"` |

Never `--color-orange` or `--text-15`: if the brand colour or size changes, the name would lie.

#### 0.2.5 Data, storage and configuration

| Thing | Convention | Example |
|-------|------------|---------|
| SQL tables | `snake_case`, plural | `orders`, `order_items` |
| SQL columns | `snake_case`; foreign keys `<entity>_id` | `user_id`, `created_at` |
| Indexes / constraints | `ix_<table>_<columns>`, `uq_…`, `fk_…` | `ix_orders_user_id_created_at` |
| Firestore collections | `snake_case`, plural | `classroom_sessions`, `model_pricing` |
| Firestore fields | `snake_case` (same as the JSON) | `book_file_name`, `audio_path` |
| Storage object paths (new) | lowercase `kebab-case` segments, no spaces | `analyses/<book-id>/<model-id>/<timestamp>.pdf` |
| Environment variables | `UPPER_SNAKE_CASE`, prefixed by service; secrets end in `_KEY` / `_SECRET` / `_TOKEN` | `RAZORPAY_KEY_SECRET`, `GOOGLE_API_KEY` |
| Frontend env variables | `VITE_` prefix — **public**, URLs and flags only (§3.5) | `VITE_API_BASE_URL` |
| Log fields | `snake_case` | `request_id`, `user_id` |

#### 0.2.6 Tests

| Thing | Convention | Example |
|-------|------------|---------|
| Python test files | `test_<module>.py` | `test_orders.py` |
| Python tests | `test_<unit>_<condition>_<result>` | `test_create_order_over_limit_returns_409` |
| TypeScript test files | next to the code, `<Name>.test.ts(x)` | `OrdersPanel.test.tsx` |
| TypeScript tests | `describe("<Unit>")` + `it("<does what> when <condition>")` | `it("shows an error when the API returns 409")` |

#### 0.2.7 General rules

- **Spell words out:** `quantity`, not `qty`; `message`, not `msg`. Accepted short forms: `id`, `url`, `api`, `db`, `http`, `json`, `pdf`, `ui`.
- **One word per concept across the codebase:** pick `book` or `document`, `delete` or `remove`, and use it everywhere — in the API, the code and the UI text.
- **Plural for collections, singular for one item:** `orders` (list), `order` (one).
- **Units in names** for numbers that have one (`timeout_seconds`, `max_tokens`, `size_bytes`).
- **Renaming published names is a migration:** API fields and error codes, collections, storage paths and env vars are contracts. Add the new name, migrate readers, then remove the old one; never rename in place.
- **Enforce in CI:** `ruff` with the `N` (pep8-naming) rules; ESLint `@typescript-eslint/naming-convention` for TypeScript.

---

# Part A — React Frontend

## 1. React Core Philosophy

1. UI is a pure function of state.
2. Composition over inheritance.
3. TypeScript by default; no unjustified `any`.
4. Accessibility is part of done.
5. Measure before memoizing.
6. Colocate component, styles, tests, types.

### 1.1 Frontend checklist

| # | Practice | Section |
|---|----------|---------|
| 1 | Function components + hooks only | §2 |
| 2 | Stable list keys (never index for dynamic lists) | §2.1 |
| 3 | Full effect dependency arrays; no conditional hooks | §3.3 |
| 4 | Fetch outside render (Query/SWR/loaders) | §3.4 |
| 5 | Error boundaries on major regions | §3.7 |
| 6 | No secrets in `VITE_*` / `NEXT_PUBLIC_*` | §3.5 |
| 7 | Tokens stored safely; one refresh path; CSRF with cookies | §3.8 |
| 8 | Tailwind v4: tokens in `@theme`, components + variants, no dynamic class names | §3.9 |
| 9 | Material Design 3: colour role pairs, type scale, shapes, state layers, window size classes | §3.10 |
| 10 | Uploads with progress, authenticated downloads, cancellation and timeouts | §12.3 |

---

## 2. Components

```tsx
type UserCardProps = {
  userId: string;
  onSelect?: (id: string) => void;
};

export function UserCard({ userId, onSelect }: UserCardProps) {
  return (
    <article>
      <h2>{userId}</h2>
      {onSelect ? (
        <button type="button" onClick={() => onSelect(userId)}>
          Select
        </button>
      ) : null}
    </article>
  );
}
```

**Rules:**

- Function components only for new code; typed props required for public UI.
- Prefer named exports; default export mainly for route entry files.
- Do not declare components inside components.
- Render must be pure (no fetch, no random keys, no prop mutation).

### 2.1 Lists and keys

```tsx
{items.map((item) => (
  <Row key={item.id} item={item} />
))}
```

Stable ids only—not array index for reorderable/filterable lists, not `Math.random()`.

### 2.2 Project structure (feature-oriented)

```text
src/
  app/                 # routes (Next) or pages entry
  features/
    auth/
      components/
      hooks/
      api/             # thin clients calling FastAPI
      types.ts
      index.ts
  shared/
    components/
    lib/
    types/
  test/
```

- `shared/` must not import from `features/`.
- Feature `api/` modules wrap FastAPI endpoints; components do not scatter raw `fetch` URLs.

---

## 3. TypeScript, State, Hooks, Data

### 3.1 TypeScript baseline

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "skipLibCheck": true
  }
}
```

- Prefer `type` for props; React event types for handlers.
- Discriminated unions for async UI: `idle | loading | error | success`.

### 3.2 State decision guide

| Need | Prefer |
|------|--------|
| Local UI | `useState` / `useReducer` |
| Shared subtree | Lift state or Context |
| Server/cache data | TanStack Query / SWR |
| Complex global client | Zustand / Redux Toolkit (team choice) |

Do not treat global client stores as the system of record for server data without cache invalidation.

### 3.3 Hooks

- Enforce `eslint-plugin-react-hooks` (rules-of-hooks + exhaustive-deps as errors).
- Effects: full dependency arrays; abort fetches on cleanup.
- `useMemo` / `useCallback` only after measuring or for stable deps of memoized children.

### 3.4 Data fetching against FastAPI

```tsx
import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/lib/api";

export function useOrders() {
  return useQuery({
    queryKey: ["orders"],
    queryFn: ({ signal }) => api.get<Order[]>("/api/v1/orders", { signal }),
  });
}
```

**Standards:**

- Central API client attaches `Authorization`, `Content-Type`, and parses the shared error envelope (§12).
- Handle pending / error / empty in UI; disable submit while mutations are in flight.
- On `401`, clear session and route to login (once; avoid retry storms).

### 3.5 Forms, a11y, security (frontend)

- Label every input; announce errors (`role="alert"` / `aria-describedby`).
- Keyboard paths and visible focus styles required.
- No `dangerouslySetInnerHTML` without sanitization.
- `rel="noopener noreferrer"` on `target="_blank"`.
- Client env is public—never put private API keys there.

### 3.6 Testing (frontend)

- Vitest/Jest + Testing Library; query by role and label.
- MSW for HTTP mocks against FastAPI-shaped responses.
- Assert user-visible behavior, not private state.

### 3.7 Error boundaries

Wrap each major region (route, sidebar, panel) so one render error does not blank the whole app.

```tsx
import { ErrorBoundary } from "react-error-boundary";

function RegionFallback({ error, resetErrorBoundary }: { error: Error; resetErrorBoundary: () => void }) {
  return (
    <div role="alert">
      <p>Something went wrong in this section.</p>
      <button type="button" onClick={resetErrorBoundary}>Try again</button>
    </div>
  );
}

<ErrorBoundary FallbackComponent={RegionFallback} onError={(e) => reportError(e)}>
  <OrdersPage />
</ErrorBoundary>
```

- Boundaries catch **render** errors only; async/event-handler errors go through the API client and UI state (§3.4).
- Report to monitoring in `onError`; never show stack traces to users.

### 3.8 Auth tokens on the client

| Approach | Store | Main risk | Required with it |
|----------|-------|-----------|------------------|
| Bearer token (SPA) | **In memory** (module variable / context); refresh token via httpOnly cookie or the identity provider SDK | XSS can use a token while the page is open | Short access-token lifetime; strict CSP (§11) |
| Session cookie | `HttpOnly; Secure; SameSite=Lax/Strict` cookie set by the API | CSRF | CSRF protection (§11.1) |

- Do not keep long-lived tokens in `localStorage`/`sessionStorage`: any XSS can read them.
- One refresh path: the API client refreshes once on `401` (single in-flight refresh shared by concurrent requests), retries the original request once, and on a second `401` clears the session and routes to login.
- Identity-provider SDKs (Firebase Auth, Auth0) manage storage and refresh: call their `getIdToken()` per request rather than caching tokens yourself.

### 3.9 Styling with Tailwind CSS (v4)

Tailwind is the styling standard for new UI: utility classes in JSX, design tokens in one CSS file, no hand-written CSS per component. The rules below target **Tailwind CSS v4** (CSS-first configuration; no `tailwind.config.js` needed).

#### 3.9.1 Setup (Vite)

```bash
npm install tailwindcss @tailwindcss/vite
npm install clsx tailwind-merge class-variance-authority
npm install -D prettier prettier-plugin-tailwindcss
```

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({ plugins: [react(), tailwindcss()] });
```

```css
/* src/styles/app.css — the ONLY global stylesheet; imported once in main.tsx */
@import "tailwindcss";

/* Design tokens: every colour, font and radius the app uses lives here */
@theme {
  --color-brand: #ff6b00;
  --color-brand-hover: #ff8533;
  --color-surface: #0b1622;
  --color-surface-raised: #12233a;
  --color-border: #1e3448;
  --color-text: #e2e8f0;
  --color-muted: #7a8fa6;
  --color-danger: #f87171;
  --color-success: #4ade80;
  --font-sans: "Inter", system-ui, sans-serif;
  --radius-card: 0.75rem;
}

/* Manual dark/light toggle (omit to follow prefers-color-scheme automatically) */
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
```

`@theme` variables generate utilities (`bg-brand`, `text-muted`, `border-border`, `rounded-card`) **and** are available as CSS variables (`var(--color-brand)`) for the rare place that needs raw CSS.

#### 3.9.2 Tokens, not raw values

```tsx
// ✅ token
<p className="text-muted">Saved 2 minutes ago</p>

// ❌ raw values scattered through components
<p className="text-[#7A8FA6]">Saved 2 minutes ago</p>
<p style={{ color: "#7A8FA6" }}>Saved 2 minutes ago</p>
```

- Colours, fonts, radii and shadows come from `@theme`. A new colour is a token change in `app.css`, reviewed once.
- Arbitrary values (`w-[37px]`, `text-[13px]`) are for genuine one-offs only. The same arbitrary value twice → make it a token.
- Use Tailwind's spacing scale (`p-4`, `gap-3`) rather than pixel values.

#### 3.9.3 Composing classes: `cn()` and variants

```ts
// src/shared/lib/cn.ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Join conditional classes; later classes win over conflicting earlier ones (px-2 + px-4 → px-4). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

```tsx
// src/shared/components/Button.tsx
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/cn";

const button = cva(
  "inline-flex items-center gap-2 rounded-md font-semibold transition-colors " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
    "disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-brand text-white hover:bg-brand-hover",
        secondary: "border border-border bg-surface-raised text-text hover:border-brand",
        danger: "bg-danger text-white hover:opacity-90",
      },
      size: { sm: "px-3 py-1 text-xs", md: "px-4 py-2 text-sm" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>;

export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(button({ variant, size }), className)} {...props} />;
}
```

- Repeated UI (buttons, inputs, cards, badges, modals) is a **component** with variants, not copy-pasted class strings.
- Accept `className` on shared components and merge it with `cn()` so callers can adjust layout (`mt-4`, `w-full`) without forking the component.
- Variants for meaning (`primary`, `danger`), not for one-off colours.

#### 3.9.4 Dynamic classes

Tailwind finds classes by **scanning source files for complete class names**. A class built at runtime never appears in the CSS.

```tsx
// ❌ not generated: the scanner never sees "bg-success" or "bg-danger"
<span className={`bg-${ok ? "success" : "danger"}`} />

// ✅ full class names in the source
const STATUS = { ok: "bg-success text-surface", error: "bg-danger text-white" } as const;
<span className={STATUS[status]} />

// ✅ runtime numbers: CSS variable + utility, not a computed class
<div className="h-2 w-(--progress) rounded-full bg-brand" style={{ "--progress": `${pct}%` } as React.CSSProperties} />
```

- Files outside the auto-detected sources (a shared package, classes stored in data) need `@source "../path";` in `app.css`.
- Never store Tailwind classes in the database or API responses; map API values to classes in the UI.

#### 3.9.5 Layout and responsive rules

- Flexbox/grid with `gap-*` between children; avoid margins on children for spacing.
- **`min-w-0` on flex and grid children** that hold long text, tables or code; without it they overflow their container instead of shrinking. Pair with `truncate` or `break-words`.
- Mobile-first: unprefixed classes are the small-screen layout; add `sm:`/`md:`/`lg:` for larger screens. Use the default breakpoints unless the design system defines others in `@theme`.
- Components that sit in containers of varying width (sidebar vs main panel) use container queries: `@container` on the parent, `@md:grid-cols-2` on the child.
- A named z-index scale in `@theme` (e.g. dropdown, modal, toast) instead of `z-[9999]`.

#### 3.9.6 Accessibility

- Focus: `focus-visible:outline-2 focus-visible:outline-brand` (or a ring) on every interactive element. Never `outline-none` without a visible replacement.
- Contrast: text tokens must meet WCAG AA (4.5:1 normal text, 3:1 large text) on the surfaces they are used on; check when adding tokens.
- Motion: `motion-reduce:transition-none` / `motion-reduce:animate-none` on animations.
- `sr-only` for text that only screen readers need (icon-only buttons still need an accessible name).
- Don't signal state by colour alone (add an icon or text: "⚠ Failed", not just red).

#### 3.9.7 Dark mode and themes

- Default: Tailwind's `dark:` follows `prefers-color-scheme`.
- Manual toggle: the `@custom-variant dark` line in §3.9.1, plus `data-theme="dark"` on `<html>`.
- Prefer **semantic tokens** (`bg-surface`, `text-text`) whose values switch per theme over sprinkling `dark:` on every element.

#### 3.9.8 `@apply`, custom CSS and inline styles

| Need | Use |
|------|-----|
| Reusable UI | A React component (§3.9.3) |
| Styling markup you don't control (rendered Markdown, a third-party widget) | `@apply` inside `@layer components` in `app.css` — the one legitimate use |
| A utility Tailwind lacks | `@utility name { ... }` in `app.css` |
| A value known only at runtime | `style` with a CSS variable (§3.9.4) |
| Anything else | Utility classes |

- No per-component `.css` files and no CSS-in-JS alongside Tailwind.
- Inline `style={{...}}` only for runtime values. A strict CSP (§11.2) without `'unsafe-inline'` in `style-src` blocks inline style attributes, but not Tailwind's compiled stylesheet — another reason to keep them rare.

#### 3.9.9 Readability and tooling

- `prettier-plugin-tailwindcss` sorts classes on save/CI, so diffs stay small and order is consistent.

```json
// .prettierrc
{ "plugins": ["prettier-plugin-tailwindcss"], "tailwindStylesheet": "./src/styles/app.css" }
```

- A class list longer than ~15 utilities, or repeated in two places, is a signal to extract a component or variant.
- Group long lists by concern inside `cn()` (layout / spacing / colour / state) on separate lines.
- Tests assert behaviour and roles (§3.6), never exact class strings.

#### 3.9.10 Migrating an existing app (inline styles / global CSS)

- Add Tailwind alongside the existing CSS; move tokens first (existing CSS variables → `@theme`).
- Migrate **one component at a time**; a component is either fully on Tailwind or not yet — never half inline styles, half utilities.
- Delete the old CSS rules a component used once it is migrated, so dead CSS does not accumulate.
- If the old global CSS restyles bare elements (`button`, `input`), check migrated components after Tailwind's Preflight reset is added.

### 3.10 Material Design 3 (on Tailwind)

The visual design language is **Material Design 3 (M3)**: its colour roles, type scale, shapes, elevation, state layers, motion and layout rules. It is implemented with **Tailwind tokens and our own components** (§3.9), not with a second styling system.

| Option | Decision |
|--------|----------|
| **M3 as design language, built with Tailwind** | ✅ Standard — one styling system; M3 values live in `app.css` |
| MUI (Material UI) components | ❌ Not alongside Tailwind (two styling systems, two themes). Allowed only if a project adopts MUI **instead of** Tailwind for all UI, recorded in §21 |
| Material Web (web components) | ❌ Not for React apps (extra wiring, fewer components) |

#### 3.10.1 Colour roles (light + dark)

Generate a scheme from the brand's seed colour with **Material Theme Builder** (export → CSS). Paste the light values under `:root` and the dark values under `[data-theme="dark"]`, then expose them to Tailwind with `@theme inline` so the classes switch with the theme at runtime:

```css
/* src/styles/app.css (after @import "tailwindcss") — values from Material Theme Builder */
:root {
  --md-primary: #8f4c00;            --md-on-primary: #ffffff;
  --md-primary-container: #ffdcc2;  --md-on-primary-container: #2e1500;
  --md-secondary-container: #f2dfd1; --md-on-secondary-container: #251912;
  --md-surface: #fff8f5;            --md-on-surface: #221a14;
  --md-surface-container: #f9ebe2;  --md-on-surface-variant: #52443a;
  --md-outline: #84746a;            --md-outline-variant: #d6c3b7;
  --md-error: #ba1a1a;              --md-on-error: #ffffff;
}
[data-theme="dark"] {
  --md-primary: #ffb77c;            --md-on-primary: #4c2700;
  --md-primary-container: #6d3900;  --md-on-primary-container: #ffdcc2;
  --md-secondary-container: #5a4337; --md-on-secondary-container: #f2dfd1;
  --md-surface: #19120c;            --md-on-surface: #f0dfd5;
  --md-surface-container: #261e18;  --md-on-surface-variant: #d6c3b7;
  --md-outline: #9f8d83;            --md-outline-variant: #52443a;
  --md-error: #ffb4ab;              --md-on-error: #690005;
}

@theme inline {
  --color-primary: var(--md-primary);
  --color-on-primary: var(--md-on-primary);
  --color-primary-container: var(--md-primary-container);
  --color-on-primary-container: var(--md-on-primary-container);
  --color-secondary-container: var(--md-secondary-container);
  --color-on-secondary-container: var(--md-on-secondary-container);
  --color-surface: var(--md-surface);
  --color-on-surface: var(--md-on-surface);
  --color-surface-container: var(--md-surface-container);
  --color-on-surface-variant: var(--md-on-surface-variant);
  --color-outline: var(--md-outline);
  --color-outline-variant: var(--md-outline-variant);
  --color-error: var(--md-error);
  --color-on-error: var(--md-on-error);
}
```

**Rules:**
- Use colours in **pairs**: content on a role uses its `on-` partner (`bg-primary text-on-primary`, `bg-primary-container text-on-primary-container`, `bg-surface text-on-surface`). The pairs are what make M3 contrast work in both themes.
- `primary` for the one main action on a screen; `*-container` for less prominent filled elements; `surface-container*` for cards, panels and sheets; `outline-variant` for dividers and quiet borders; `error` only for errors.
- Regenerate the whole scheme from the seed when the brand colour changes; never hand-tune single values.
- These replace the generic tokens of §3.9.1 (`brand`, `muted`, …) in an M3 app; don't keep both sets.

#### 3.10.2 Typography

M3's type scale: display, headline, title, body and label, each in large / medium / small. Define the ones you use as Tailwind text tokens (size, line height, letter spacing, weight together):

```css
@theme {
  --font-sans: "Roboto Flex", "Roboto", system-ui, sans-serif;   /* or the brand font */

  --text-headline-small: 1.5rem;   --text-headline-small--line-height: 2rem;
  --text-title-large: 1.375rem;    --text-title-large--line-height: 1.75rem;
  --text-title-medium: 1rem;       --text-title-medium--line-height: 1.5rem;
  --text-title-medium--font-weight: 500;  --text-title-medium--letter-spacing: 0.009375rem;
  --text-body-large: 1rem;         --text-body-large--line-height: 1.5rem;
  --text-body-large--letter-spacing: 0.03125rem;
  --text-body-medium: 0.875rem;    --text-body-medium--line-height: 1.25rem;
  --text-body-medium--letter-spacing: 0.015625rem;
  --text-label-large: 0.875rem;    --text-label-large--line-height: 1.25rem;
  --text-label-large--font-weight: 500;   --text-label-large--letter-spacing: 0.00625rem;
}
```

Use them by role (`text-title-large` for a page title, `text-body-medium` for body copy, `text-label-large` for buttons), not raw sizes (`text-[15px]`).

#### 3.10.3 Shape, elevation, motion

```css
@theme {
  /* Shape scale */
  --radius-extra-small: 4px;   /* chips, small text fields */
  --radius-small: 8px;
  --radius-medium: 12px;       /* cards */
  --radius-large: 16px;        /* navigation drawer, large sheets */
  --radius-extra-large: 28px;  /* dialogs */
  /* buttons and FABs use rounded-full */

  /* Elevation: M3 prefers tonal surfaces (surface-container levels); shadows only where something floats */
  --shadow-elevation-1: 0 1px 2px rgb(0 0 0 / 0.3), 0 1px 3px 1px rgb(0 0 0 / 0.15);
  --shadow-elevation-2: 0 1px 2px rgb(0 0 0 / 0.3), 0 2px 6px 2px rgb(0 0 0 / 0.15);
  --shadow-elevation-3: 0 4px 8px 3px rgb(0 0 0 / 0.15), 0 1px 3px rgb(0 0 0 / 0.3);

  /* Motion */
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-emphasized-decelerate: cubic-bezier(0.05, 0.7, 0.1, 1);
  --ease-emphasized-accelerate: cubic-bezier(0.3, 0, 0.8, 0.15);
}
```

- Durations: 100–200 ms for small changes (hover, toggles), 250–400 ms for things entering or leaving the screen. `ease-standard` by default; emphasized easings for larger transitions.
- Always pair with `motion-reduce:transition-none` (§3.9.6).

#### 3.10.4 State layers (hover, focus, pressed)

M3 shows interaction as a translucent layer of the **content colour** over the element: hover 8%, focus 10%, pressed 10%. One utility gives every interactive component the same behaviour:

```css
@utility state-layer {
  position: relative;
  isolation: isolate;
  &::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background-color: currentColor;   /* the on- colour of the element */
    opacity: 0;
    pointer-events: none;
    transition: opacity 150ms var(--ease-standard);
  }
  &:hover::after { opacity: 0.08; }
  &:focus-visible::after, &:active::after { opacity: 0.1; }
  &:disabled::after { opacity: 0; }
}
```

Keep the visible focus outline as well (§3.9.6); the state layer is not a focus indicator on its own.

#### 3.10.5 Layout: window size classes

```css
@theme {
  --breakpoint-medium: 600px;     /* tablets in portrait, large unfolded phones */
  --breakpoint-expanded: 840px;   /* tablets in landscape, small laptops */
  --breakpoint-large: 1200px;
  --breakpoint-extra-large: 1600px;
}
```

| Window class | Width | Typical layout |
|--------------|-------|----------------|
| Compact | < 600 px | One pane; navigation bar at the bottom |
| Medium | 600–839 px | One pane (or list + detail on wide content); navigation rail |
| Expanded | 840–1199 px | Two panes (e.g. book list + answer); navigation rail or drawer |
| Large / extra-large | ≥ 1200 px | Two panes with wider margins; navigation drawer |

Design compact first (unprefixed classes), then `medium:` / `expanded:` / `large:`. Margins: 16 px compact, 24 px from medium up.

#### 3.10.6 Components

Build each M3 component once in `src/shared/components/` with `cva` variants (§3.9.3):

```tsx
const button = cva(
  "state-layer inline-flex h-10 items-center justify-center gap-2 rounded-full px-6 text-label-large " +
    "transition-shadow duration-200 ease-standard motion-reduce:transition-none " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
    "disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        filled: "bg-primary text-on-primary hover:shadow-elevation-1",
        tonal: "bg-secondary-container text-on-secondary-container",
        outlined: "border border-outline text-primary",
        text: "px-3 text-primary",
        elevated: "bg-surface-container text-primary shadow-elevation-1 hover:shadow-elevation-2",
      },
    },
    defaultVariants: { variant: "filled" },
  },
);
```

| Component | M3 essentials |
|-----------|---------------|
| Buttons | 40 px high, `rounded-full`, `text-label-large`; **one filled button per area** for the main action, tonal/outlined for secondary, text for low emphasis |
| Text fields | Filled or outlined, 56 px high; label always visible (floating label or label above); supporting/error text below, linked with `aria-describedby` |
| Cards | `rounded-medium`; filled (`surface-container`), outlined (`outline-variant` border) or elevated (`shadow-elevation-1`) |
| Dialogs | `rounded-extra-large`, `surface-container` background, title in `text-headline-small`; actions as text buttons at the bottom right; focus trapped inside, Esc closes |
| Chips | `rounded-small` (8 px), 32 px high; filter chips for toggles (e.g. selected books), assist chips for actions |
| Navigation | Bar (compact), rail (medium/expanded), drawer (large) — §3.10.5 |
| Snackbars | Short status messages at the bottom ("Saved"); not for errors that need action |

**Icons:** Material Symbols (one style — Outlined or Rounded — across the app), 24 px, decorative icons `aria-hidden="true"`, icon-only buttons with an `aria-label`. Self-host the icon font or use an SVG icon package rather than loading it from a third-party CDN at runtime (CSP, §11.2).

**Touch targets:** at least 48 × 48 px for anything clickable, even when the visible element is smaller (pad the button, not just the icon).

#### 3.10.7 Accessibility in M3 terms

- The generated role pairs meet contrast requirements; custom colours outside the scheme must be checked (§3.9.6).
- Don't put `on-surface-variant` text on `surface-container-highest` for small text without checking contrast.
- Disabled content uses reduced opacity, but disabled controls must still be explained (e.g. a tooltip saying why).
- Dark theme is a scheme switch (`data-theme="dark"`), not inverted colours.

---

# Part B — FastAPI Backend

## 4. FastAPI Core Philosophy

1. **One clear path per feature** — routers → services → repositories.
2. **Validate at the edge** — Pydantic for body, query, path; trust nothing from the client.
3. **Dependencies over globals** — DB sessions, settings, user via `Depends`.
4. **Async by default** — `async def` + async drivers; CPU-bound work in thread/process pools.
5. **Structured errors** — stable machine `code` + human `message` + optional `details`.
6. **OpenAPI is documentation** — accurate models, summaries, and response codes.

---

## 5. Project Structure

```text
backend/
  app/
    main.py              # FastAPI app factory, middleware
    api/
      v1/
        router.py        # includes sub-routers
        routes/
          health.py
          auth.py
          orders.py
    core/
      config.py          # pydantic-settings
      security.py        # JWT / password helpers
      logging.py
    models/              # domain / ORM models
    schemas/             # Pydantic request/response DTOs
    services/            # business logic
    repositories/        # DB access
    deps.py              # shared Depends()
  tests/
  pyproject.toml
  Dockerfile
```

**Rules:**

- Routers stay thin: parse → call service → return schema.
- No SQL or provider SDKs inside route functions when a service/repository exists.
- Version public HTTP under `/api/v1` (or equivalent).

---

## 6. App Factory and Settings

```python
# app/core/config.py
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "api"
    environment: str = "local"  # local | staging | prod
    debug: bool = False
    cors_origins: list[str] = ["http://localhost:5173"]
    database_url: str
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    auth_uses_cookies: bool = False   # True only for cookie sessions (then CSRF is required, §11.1)

from functools import lru_cache

@lru_cache
def get_settings() -> Settings:
    """Read env / .env once per process, not on every request (it is used as a dependency)."""
    return Settings()
```

In tests, override it (`app.dependency_overrides[get_settings] = lambda: Settings(...)`) or call `get_settings.cache_clear()` after changing the environment.

```python
# app/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import register_exception_handlers   # §12.1
from app.core.logging import RequestIdMiddleware, configure_logging   # §15.1

@asynccontextmanager
async def lifespan(app: FastAPI):
    # startup: pools, clients
    yield
    # shutdown: close pools

def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging()
    app = FastAPI(title=settings.app_name, lifespan=lifespan)
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=settings.auth_uses_cookies,   # only needed for cookie auth
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"],
        expose_headers=["X-Request-ID", "Content-Disposition"],   # readable by JS: request id, download filenames
    )
    register_exception_handlers(app)          # inside the factory, not on a module-level app
    app.include_router(api_router, prefix="/api/v1")
    return app

app = create_app()
```

**Standards:**

- Use **pydantic-settings v2** (`model_config`, not class-based `Config`).
- Never hardcode secrets; load from env / secret manager.
- CORS: explicit origins in staging/prod—not `*`. `allow_credentials=True` only when auth uses cookies; Bearer tokens do not need it.
- Register exception handlers and middleware **inside** `create_app()` so every app instance (including test apps) gets them.

---

## 7. Schemas (Pydantic v2)

```python
# app/schemas/orders.py
from pydantic import BaseModel, Field, ConfigDict
from datetime import datetime

class OrderCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    quantity: int = Field(gt=0, le=1000)

class OrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    quantity: int
    created_at: datetime
```

**Rules:**

- Separate **Create / Update / Read** models when fields differ.
- `from_attributes=True` for ORM objects.
- Field constraints (`Field(...)`) double as OpenAPI docs and validation.
- Never return ORM models directly from routes—always response schemas.

---

## 8. Dependencies and Auth

```python
# app/deps.py
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.security import decode_token
from app.core.config import Settings, get_settings

security = HTTPBearer(auto_error=True)

def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    settings: Settings = Depends(get_settings),
) -> dict:
    # Sync JWT decode is OK for pure CPU; if using network JWKS, use async + httpx
    payload = decode_token(credentials.credentials, settings)
    if not payload or "sub" not in payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    return {"id": payload["sub"], "email": payload.get("email")}
```

```python
# app/api/v1/routes/orders.py
from fastapi import APIRouter, Depends
from app.deps import get_current_user
from app.schemas.orders import OrderCreate, OrderRead
from app.services.orders import OrderService

router = APIRouter(prefix="/orders", tags=["orders"])

@router.post("", response_model=OrderRead, status_code=201)
async def create_order(
    body: OrderCreate,
    user: dict = Depends(get_current_user),
    service: OrderService = Depends(),
) -> OrderRead:
    return await service.create(user_id=user["id"], data=body)
```

**Standards:**

- Protect routes with `Depends(get_current_user)` (or role checks).
- Sync vs async dependencies: FastAPI runs plain `def` dependencies in a threadpool, so a **blocking** call (Firebase Admin `verify_id_token`, `requests`, a sync SDK) is safe in a `def` dependency. It is **not** safe in an `async def` dependency—there it blocks the event loop; use an async client or `await asyncio.to_thread(...)`. See §9.
- Authorization (can this user touch this row?) lives in the service layer, not only “is logged in.”
- Prefer `Annotated[T, Depends(...)]` type aliases for reuse and clearer signatures.

### 8.1 Dependency Injection patterns

FastAPI resolves a **tree** of callables per request. Pass the callable to `Depends`—do not call it yourself. The same dependency is cached once per request unless `use_cache=False`.

| Pattern | When to use |
|---------|-------------|
| Function + `Depends` | Query/header helpers, settings, auth |
| Sub-dependencies | Layer user → service → db |
| `yield` dependency | DB session, clients, locks (setup / teardown) |
| Class as dependency | Group related query params into one object |
| Callable instance | Parameterized guards (`RequirePermission("orders:write")`) |
| Router/`app` `dependencies=[...]` | Side-effect guards for a whole group (still declare param if you need the value) |
| `dependency_overrides` | Tests: replace `get_db` / `get_current_user` without patching globals |

```python
from typing import Annotated
from collections.abc import AsyncIterator
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise

DbSession = Annotated[AsyncSession, Depends(get_db)]
CurrentUser = Annotated[dict, Depends(get_current_user)]
```

### 8.2 Dependency **scope** (`yield` teardown timing)

Requires **FastAPI ≥ 0.121.0**. `Depends(..., scope=...)` controls when code **after** `yield` runs for generator dependencies.

| Scope | Teardown runs | Default? |
|-------|----------------|----------|
| `"request"` | **After** the response is sent to the client | Yes (for `yield` deps if omitted) |
| `"function"` | **After** the path operation function returns, **before** the response is sent | Opt-in |

```text
scope="function":  setup → path operation → teardown → send response
scope="request":   setup → path operation → send response → teardown
```

```python
from typing import Annotated
from fastapi import Depends

def get_username():
    try:
        yield "Rick"
    finally:
        # with scope="function": runs before response is sent
        print("cleanup")

@app.get("/users/me")
def me(username: Annotated[str, Depends(get_username, scope="function")]):
    return username
```

**When to use which**

| Need | Prefer |
|------|--------|
| StreamingResponse / SSE still needs the resource while the body streams | `"request"` (default) so teardown waits until the stream finishes |
| Release pool connections or locks as soon as the handler returns (not while the network drains) | `"function"` |
| Hold a scarce resource and `max_concurrency` should free it before the client fully receives bytes | Often `"function"` so the slot is released earlier |

**Sub-dependency rules**

- A `"request"`-scoped dependency may only depend on other `"request"`-scoped deps.
- A `"function"`-scoped dependency may depend on `"function"` **or** `"request"` deps (teardown order still allows the outer exit code to use inner resources first).

**Also on `Depends`**

- `use_cache` (default `True`): one solve per request for the same callable.
- `max_concurrency`: limit parallel executions of that dependency; for `yield` deps the slot is held until teardown finishes, so **scope** affects how long the slot is occupied.
  - **Each `Depends()` object has its own limit.** `Depends(get_llm_slot, max_concurrency=5)` written inline on three routes gives three separate limits of 5. To share one limit, define one `Annotated` alias and reuse it:

    ```python
    LlmSlot = Annotated[None, Depends(get_llm_slot, max_concurrency=5)]   # one shared limit
    ```
  - Limits are per event loop and per worker process: with 4 Uvicorn workers, the real cap is 4 × 5. Use a gateway or Redis semaphore for a global cap.
  - Waiting requests hold an open connection; pair with a timeout so clients are not left hanging.

**Standards for this codebase**

1. Document scope on every `yield` dependency that is not the default.
2. Default DB sessions: `"request"` if any route streams from the session; otherwise `"function"` is acceptable to return connections to the pool sooner.
3. Prefer path-operation-level `Depends(..., scope="function")` over relying only on router-level parameterless deps until the FastAPI version includes the 0.121.1+ router scope fixes.
4. Do not assume teardown runs before the client reads the body unless `scope="function"` is set (or you are on older pre-0.118 behavior—do not depend on that).

**Tests:** override `get_db` with a simple generator or async generator; clear `app.dependency_overrides` after the test module.

---

## 9. Async and I/O Rules

| Pattern | Do |
|---------|-----|
| DB | Async engine/session (e.g. SQLAlchemy async, asyncpg) |
| HTTP outbound | One shared `httpx.AsyncClient` with timeouts (§9.1) |
| Blocking SDK inside `async def` | `await asyncio.to_thread(...)` |
| Route that only calls blocking libraries | Plain `def` route (FastAPI runs it in the threadpool) |
| Route that awaits async libraries | `async def` |
| CPU-heavy (parsing large PDFs, embeddings on CPU) | Process pool or a dedicated worker/job (§13.1) — not the event loop and not the threadpool |

**Never** call blocking `requests`, sync ORM, or sync file/network I/O directly inside `async def` routes or dependencies.

**Threadpool limits:** plain `def` routes/dependencies share AnyIO's threadpool (40 threads by default). Long blocking calls (LLM calls, slow SDKs) can exhaust it and stall every sync route. Raise the limit deliberately at startup if needed, keep blocking calls short with timeouts, and move long work to jobs (§13.1).

```python
import anyio.to_thread

@asynccontextmanager
async def lifespan(app: FastAPI):
    anyio.to_thread.current_default_thread_limiter().total_tokens = 80   # only if measured
    yield
```

### 9.1 Outbound HTTP

```python
import httpx

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, connect=3.0),
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
    )
    yield
    await app.state.http.aclose()

def get_http(request: Request) -> httpx.AsyncClient:
    return request.app.state.http
```

- Create clients once in lifespan; never one per request.
- Always set timeouts (connect + read); no unbounded waits on providers.
- Retry only idempotent requests and transient errors (connect errors, 429/502/503/504), with backoff and a small cap; honour `Retry-After`.

---

## 10. Routing and HTTP Semantics

```python
@router.get("/{order_id}", response_model=OrderRead)
async def get_order(order_id: str, user: dict = Depends(get_current_user), service: OrderService = Depends()):
    order = await service.get(order_id, user_id=user["id"])
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return order
```

| Status | Use |
|--------|-----|
| 200/201 | Success / created |
| 400 | Malformed client input (prefer 422 from validation when possible) |
| 401 | Missing/invalid auth |
| 403 | Authenticated but not allowed |
| 404 | Resource missing **or** hide existence if that is a security requirement |
| 409 | Conflict (duplicate, version) |
| 422 | Validation / semantic rejection clients should not blind-retry |
| 429 | Rate limit; include `Retry-After` when possible |
| 502/503 | Upstream/dependency failure |

### 10.1 Pagination

- Lists are always paginated; default and maximum page size enforced server-side.
- Prefer **cursor** pagination for feeds and large/changing tables; offset only for small, stable admin lists.

```python
from typing import Annotated, Generic, TypeVar
from fastapi import Depends, Query
from pydantic import BaseModel

T = TypeVar("T")

class PageParams(BaseModel):
    limit: int = 20
    cursor: str | None = None

def page_params(
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> PageParams:
    return PageParams(limit=limit, cursor=cursor)

class Page(BaseModel, Generic[T]):
    items: list[T]
    next_cursor: str | None = None   # None = last page

Paging = Annotated[PageParams, Depends(page_params)]
```

Cursors are opaque to the client (e.g. base64 of the last sort key); never expose raw DB offsets as the contract.

### 10.2 Idempotency (payments and other non-repeatable POSTs)

Network retries and double-clicks must not charge twice or create duplicates.

- The client sends `Idempotency-Key: <uuid>` (generated once per user action, reused on retry).
- The server stores `(user_id, key) → status + response` for a fixed window (e.g. 24 h). A repeat with the same key returns the stored response; the same key with a **different** body returns `409`.
- Store the key in the same transaction as the side effect, or reserve it first with a unique constraint so concurrent duplicates cannot both proceed.
- Provider webhooks (payment gateways) are also retried: deduplicate on the provider's event id.

---

## 11. Security (backend)

- Hash passwords with Argon2/bcrypt (never roll your own).
- JWT: short-lived access tokens; rotate secrets; validate `exp`, `iss`, `aud` as applicable.
- HTTPS only in staging/prod; secure cookie flags if using cookies (`HttpOnly`, `Secure`, `SameSite`).
- Rate-limit auth and expensive endpoints at gateway or middleware.
- SQL via bound parameters / ORM only—never string-built queries from user input.
- File uploads: size limits, content-type allowlist, storage outside web root (§11.3).
- Security headers on every response (§11.2).
- Dependency scanning in CI (`pip-audit`, `npm audit` / Dependabot); pin versions with a lock file (`uv.lock`, `package-lock.json`).

### 11.1 CSRF (cookie auth only)

Bearer tokens sent by JavaScript are not sent automatically by the browser, so they are not exposed to CSRF. Cookies are. With cookie sessions:

- `SameSite=Lax` (or `Strict`) on the session cookie, plus
- a CSRF token: double-submit (a non-HttpOnly `csrf` cookie echoed in an `X-CSRF-Token` header and compared server-side) or a synchronizer token, checked on every state-changing method (POST/PUT/PATCH/DELETE);
- never perform state changes on GET.

### 11.2 Security headers

| Header | Value (starting point) |
|--------|------------------------|
| `Content-Security-Policy` | `default-src 'self'; connect-src 'self' https://api.example.com; frame-ancestors 'none'` (tighten per app) |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (HTTPS only) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |

Set them on the static host (CDN / Firebase Hosting) for the React app, and via middleware on the API.

### 11.3 Uploads

```python
from fastapi import UploadFile, HTTPException

MAX_BYTES = 50 * 1024 * 1024
ALLOWED = {"application/pdf"}

@router.post("/files", status_code=201)
async def upload(file: UploadFile, user: CurrentUser, storage: Storage = Depends()):
    if file.content_type not in ALLOWED:
        raise HTTPException(415, "Only PDF files are accepted.")
    size = 0
    async with storage.open_writer(owner=user["id"]) as out:   # stream to storage, not memory
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_BYTES:
                await out.abort()
                raise HTTPException(413, "File is larger than 50 MB.")
            await out.write(chunk)
    return {"id": out.id, "bytes": size}
```

- Check the declared type **and** the content (magic bytes) before processing; never trust the filename.
- Generate storage names server-side; never use the client's filename as a path.
- Enforce the size limit at the proxy/gateway too (request body limit).

---

## 12. API Contract with React

### 12.1 Error envelope

Every error response — raised, validation, unknown route, or unexpected crash — has the same shape, and carries the request id (§15.1).

```python
# app/schemas/errors.py
from pydantic import BaseModel

class ErrorBody(BaseModel):
    code: str
    message: str
    details: dict | list | None = None
    request_id: str | None = None
```

```python
# app/core/errors.py
import logging
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)

_CODES = {400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
          405: "method_not_allowed", 409: "conflict", 413: "payload_too_large",
          415: "unsupported_media_type", 422: "validation_error", 429: "rate_limited",
          502: "upstream_error", 503: "unavailable"}

def _body(request: Request, status: int, code: str, message: str, details=None) -> JSONResponse:
    rid = getattr(request.state, "request_id", None)
    # Set the header here too: the catch-all 500 handler runs outside RequestIdMiddleware.
    return JSONResponse(status_code=status,
                        content={"code": code, "message": message, "details": details, "request_id": rid},
                        headers={"X-Request-ID": rid} if rid else None)

def register_exception_handlers(app: FastAPI) -> None:
    # Starlette's HTTPException is the base class: this also catches FastAPI's HTTPException
    # AND the 404/405 Starlette raises for unknown routes.
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        if isinstance(exc.detail, dict):          # raise HTTPException(409, {"code": ..., "message": ...})
            code = exc.detail.get("code", _CODES.get(exc.status_code, "http_error"))
            message = exc.detail.get("message", "")
            details = exc.detail.get("details")
        else:
            code, message, details = _CODES.get(exc.status_code, "http_error"), str(exc.detail), None
        resp = _body(request, exc.status_code, code, message, details)
        if exc.headers:                           # e.g. Retry-After, WWW-Authenticate
            resp.headers.update(exc.headers)
        return resp

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        fields = [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in exc.errors()]
        return _body(request, 422, "validation_error", "Some fields are invalid.", fields)

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception):
        logger.exception("Unhandled error")       # full trace in logs only
        return _body(request, 500, "internal_error", "Something went wrong. Please try again.")
```

- Stable `code` strings are the contract; `message` is for humans and may change.
- Never put stack traces, SQL or provider error text in `message`.
- Domain errors: raise `HTTPException(status, {"code": "insufficient_balance", "message": "..."})` so the client can branch on `code`.

React client:

```ts
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public requestId?: string,
  ) {
    super(message);
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  let body: { code?: string; message?: string; details?: unknown; request_id?: string } = {};
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  throw new ApiError(res.status, body.code ?? "unknown", body.message ?? res.statusText, body.details,
                     body.request_id ?? res.headers.get("X-Request-ID") ?? undefined);
}
```

Show `message` to the user; branch on `code`; log `request_id` (and show it in error UI so support can find the server log line).

### 12.2 Types alignment

Options (pick one team standard):

1. **OpenAPI codegen** — `openapi-typescript` / orval from `/openapi.json`.
2. **Hand-maintained** shared types doc + PR checklist when schemas change.
3. **Zod** on the client mirroring Pydantic (validate responses in dev).

Any change to public Pydantic models requires a frontend type update in the same PR when contracts break.

### 12.3 React ↔ FastAPI end to end

One feature followed through every layer. Each layer has one job; nothing skips a layer (no `fetch` in components, no SQL in routes).

```text
Component ─► hook (React Query) ─► feature api module ─► shared API client ─► HTTP
   ▲                                                                           │
   └── typed result / ApiError ◄── parseResponse (§12.1) ◄── JSON ◄────────────┘
HTTP ─► CORS + request id (§6, §15.1) ─► route (validate, auth) ─► service (rules, authz) ─► repository ─► DB
```

#### 12.3.1 Backend: schema → service → route

```python
# app/schemas/orders.py
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

class OrderCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    quantity: int = Field(gt=0, le=1000)

class OrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    quantity: int
    created_at: datetime
```

```python
# app/services/orders.py
from fastapi import HTTPException

class OrderService:
    def __init__(self, repo: OrderRepository = Depends()):
        self.repo = repo

    async def list(self, user_id: str, page: PageParams) -> Page[OrderRead]:
        rows, next_cursor = await self.repo.list_for_user(user_id, limit=page.limit, cursor=page.cursor)
        return Page[OrderRead](items=[OrderRead.model_validate(r) for r in rows], next_cursor=next_cursor)

    async def create(self, user_id: str, data: OrderCreate, idempotency_key: str | None) -> OrderRead:
        if await self.repo.count_open(user_id) >= 50:
            raise HTTPException(409, {"code": "too_many_orders", "message": "You already have 50 open orders."})
        row = await self.repo.create(user_id, data, idempotency_key=idempotency_key)   # §10.2
        return OrderRead.model_validate(row)
```

```python
# app/api/v1/routes/orders.py
from typing import Annotated
from fastapi import APIRouter, Depends, Header

router = APIRouter(prefix="/orders", tags=["orders"])
Service = Annotated[OrderService, Depends()]

@router.get("", response_model=Page[OrderRead], summary="List my orders")
async def list_orders(user: CurrentUser, service: Service, page: Paging):
    return await service.list(user["id"], page)

@router.post("", response_model=OrderRead, status_code=201, summary="Create an order")
async def create_order(body: OrderCreate, user: CurrentUser, service: Service,
                       idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None):
    return await service.create(user["id"], body, idempotency_key)
```

#### 12.3.2 Contract: generate the TypeScript types

```bash
# whenever a schema changes (CI fails if the generated file differs — §15.2)
npx openapi-typescript http://localhost:8000/openapi.json -o src/shared/api/schema.d.ts
```

```ts
// src/features/orders/types.ts — names the frontend uses, taken from the generated contract
import type { components } from "@/shared/api/schema";
export type Order = components["schemas"]["OrderRead"];
export type OrderCreate = components["schemas"]["OrderCreate"];
export type OrderPage = components["schemas"]["Page_OrderRead_"];
```

Never hand-write a type that the backend already defines.

#### 12.3.3 Frontend: api module → hooks → component

```ts
// src/features/orders/api.ts — the ONLY place that knows these URLs
import { api } from "@/shared/lib/api";
import type { Order, OrderCreate, OrderPage } from "./types";

export const ordersApi = {
  list: (cursor: string | null, signal?: AbortSignal) =>
    api.get<OrderPage>(`/api/v1/orders?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal }),
  create: (body: OrderCreate, idempotencyKey: string) =>
    api.post<Order>("/api/v1/orders", body, { headers: { "Idempotency-Key": idempotencyKey } }),
};
```

```ts
// src/features/orders/hooks.ts
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ordersApi } from "./api";

export const orderKeys = { all: ["orders"] as const };

export function useOrders() {
  return useInfiniteQuery({
    queryKey: orderKeys.all,
    queryFn: ({ pageParam, signal }) => ordersApi.list(pageParam, signal),   // signal: cancelled on unmount
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });
}

export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    // one key per user action; React Query's own retry reuses it, so a retry can't create twice
    mutationFn: (body: OrderCreate) => ordersApi.create(body, crypto.randomUUID()),
    onSuccess: () => qc.invalidateQueries({ queryKey: orderKeys.all }),
  });
}
```

```tsx
// src/features/orders/components/OrdersPanel.tsx
export function OrdersPanel() {
  const orders = useOrders();
  const create = useCreateOrder();

  if (orders.isPending) return <Spinner label="Loading orders" />;
  if (orders.isError) return <ErrorNotice error={orders.error} onRetry={() => orders.refetch()} />;

  const items = orders.data.pages.flatMap((p) => p.items);
  return (
    <section aria-labelledby="orders-title">
      <h2 id="orders-title" className="text-title-large">Orders</h2>
      {items.length === 0 ? <p>No orders yet.</p> : (
        <ul>{items.map((o) => <OrderRow key={o.id} order={o} />)}</ul>
      )}
      {orders.hasNextPage && (
        <Button variant="text" onClick={() => orders.fetchNextPage()} disabled={orders.isFetchingNextPage}>
          Load more
        </Button>
      )}
      <NewOrderForm
        busy={create.isPending}
        error={create.error}                                   // ApiError: show .message, branch on .code
        onSubmit={(body) => create.mutate(body)}
      />
    </section>
  );
}
```

```tsx
// src/shared/components/ErrorNotice.tsx — one way to show API errors everywhere
export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  return (
    <div role="alert">
      <p>{e?.message ?? "Something went wrong."}</p>
      {e?.code === "rate_limited" && <p>Please wait a moment and try again.</p>}
      {onRetry && <Button variant="text" onClick={onRetry}>Try again</Button>}
      {e?.requestId && <p className="text-body-medium">Reference: {e.requestId}</p>}
    </div>
  );
}
```

(`ApiError` from §12.1 gains a `requestId` field, read from the envelope's `request_id`.)

#### 12.3.4 Uploads (with progress)

`fetch` cannot report upload progress, so file uploads use `XMLHttpRequest` in one shared helper:

```ts
// src/shared/lib/upload.ts
export async function uploadFile<T>(path: string, file: File, opts: {
  field?: string; maxBytes?: number; accept?: string[];
  onProgress?: (pct: number) => void; signal?: AbortSignal;
} = {}): Promise<T> {
  const { field = "file", maxBytes = 50 * 1024 * 1024, accept, onProgress, signal } = opts;
  if (file.size > maxBytes) throw new ApiError(413, "payload_too_large", `File is larger than ${maxBytes / 1048576} MB.`);
  if (accept && !accept.includes(file.type)) throw new ApiError(415, "unsupported_media_type", "This file type isn't accepted.");

  const form = new FormData();
  form.append(field, file);                         // do NOT set Content-Type: the browser adds the boundary
  const token = await getToken();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const body = (() => { try { return JSON.parse(xhr.responseText); } catch { return {}; } })();
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, body.code ?? "unknown", body.message ?? xhr.statusText, body.details));
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error", "Upload failed: check your connection."));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    xhr.send(form);
  });
}
```

- Client checks (size, type) are for fast feedback only; the server checks again (§11.3).
- Show progress and a Cancel button for anything over a few MB.
- Large files (hundreds of MB): upload straight to storage with a short-lived **signed upload URL** issued by FastAPI, then tell the API the upload is done — the file never passes through the API server.

#### 12.3.5 Downloads (PDFs, audio)

Protected files need the `Authorization` header, so a plain `<a href>` cannot fetch them. Fetch as a blob, then save or play it:

```ts
// src/shared/lib/download.ts
export async function fetchBlob(path: string, signal?: AbortSignal) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${await getToken()}` }, signal });
  if (!res.ok) await parseResponse(res);                       // throws ApiError from the envelope
  const disposition = res.headers.get("Content-Disposition") ?? "";   // needs expose_headers (§6)
  const filename = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  return { blob: await res.blob(), filename: filename ? decodeURIComponent(filename) : undefined };
}

export async function saveFile(path: string, fallbackName: string) {
  const { blob, filename } = await fetchBlob(path);
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename ?? fallbackName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);            // free memory
}
```

```python
# FastAPI side
from fastapi.responses import StreamingResponse
from urllib.parse import quote

@router.get("/reports/{report_id}/pdf")
async def download_report(report_id: str, user: CurrentUser, service: ReportService = Depends()):
    stream, name = await service.open_pdf(report_id, user_id=user["id"])     # authz in the service
    return StreamingResponse(stream, media_type="application/pdf",
                             headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"})
```

- For audio/video, play the object URL in `<audio src>` and **revoke it** when the player closes or the component unmounts.
- Large media (tens of MB and up): return a short-lived **signed URL** for the file in storage and let the browser load it directly — it streams and seeks without holding the whole file in memory, and the API server isn't tied up.
- Stream from storage on the server (`StreamingResponse`); never read a large file fully into memory.

#### 12.3.6 Cancellation and timeouts

```ts
// Every request: cancelled when the caller aborts OR after 30 s, whichever comes first.
const signal = AbortSignal.any([callerSignal ?? new AbortController().signal, AbortSignal.timeout(30_000)]);
```

- React Query passes a `signal` to `queryFn`: forward it to the API client, so leaving a page cancels its requests.
- Manual fetches in effects: create an `AbortController` in the effect and abort it in the cleanup.
- Treat `AbortError` as "cancelled" (no error message), and `TimeoutError` as a real error ("The server took too long").
- Cancelling a request stops the **browser** waiting; it does not stop work already running on the server. Long server work runs as a job with its own cancel endpoint (§13.1).

#### 12.3.7 Base URL per environment and the dev proxy

```ts
// vite.config.ts — local dev: the browser calls /api on the Vite server, which forwards to FastAPI
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { "/api": { target: "http://localhost:8000", changeOrigin: true } } },
});
```

```bash
# .env.development  → empty: same origin, goes through the proxy (no CORS in dev)
VITE_API_BASE_URL=
# .env.production   → the deployed API origin
VITE_API_BASE_URL=https://api.example.com
```

- `VITE_*` values are baked into the build and are **public** (§3.5): URLs only, never keys.
- Production uses explicit CORS origins (§6); if the frontend and API share a domain behind one load balancer, the base URL can stay empty there too.

#### 12.3.8 Rules for the whole path

| Layer | Owns | Never does |
|-------|------|------------|
| Component | Rendering, user events, loading/empty/error states | Build URLs, call `fetch`, parse errors |
| Hook | Query keys, caching, invalidation, retries | Know HTTP details |
| Feature api module | URLs, query strings, headers for that feature | Hold state |
| Shared API client | Base URL, auth, JSON, error envelope, refresh, timeouts | Know about features |
| Route | Validation, auth dependency, response model | Business rules, SQL |
| Service | Business rules, authorization ("may this user…"), domain errors | HTTP details |
| Repository | Queries | Authorization decisions |

---

## 13. Streaming (SSE) — React ↔ FastAPI

### Backend

```python
import asyncio
import json
from fastapi import Request
from fastapi.responses import StreamingResponse

def sse(event: dict) -> str:
    # One JSON object per event: newlines inside text cannot break the frame.
    return f"data: {json.dumps(event)}\n\n"

@router.post("/chat/stream")
async def chat_stream(body: ChatRequest, request: Request, user: CurrentUser, service: ChatService = Depends()):
    async def events():
        stream = service.stream_tokens(body.message, user_id=user["id"])
        try:
            async for token in stream:
                if await request.is_disconnected():       # client left: stop paying for tokens
                    break
                yield sse({"type": "token", "text": token})
            else:
                yield sse({"type": "done"})
        except Exception:
            logger.exception("Stream failed")
            yield sse({"type": "error", "code": "stream_failed",
                       "message": "The answer stopped unexpectedly. Please try again."})
        finally:
            await stream.aclose()                        # release the upstream connection

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},   # stop proxy buffering
    )
```

- **Typed events** (`token` / `done` / `error`), not a magic `"[DONE]"` string that a real token could equal.
- **Errors after the stream starts** cannot change the HTTP status (already 200): send an `error` event.
- **Disconnects:** check `request.is_disconnected()` and close the upstream stream, or you keep paying for tokens nobody reads.
- **Heartbeats:** for streams with long silent gaps, send a comment line (`": ping\n\n"`) every ~15 s so proxies and load balancers do not close the connection.
- Resources used while streaming need request-scoped dependencies (§8.2).

### Frontend

```ts
type StreamEvent =
  | { type: "token"; text: string }
  | { type: "done" }
  | { type: "error"; code: string; message: string };

const response = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
if (!response.ok || !response.body) {
  throw await toApiError(response);           // envelope from §12.1; do not start the reader
}
const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = "";
outer: while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const frames = buffer.split("\n\n");
  buffer = frames.pop() ?? "";                // keep the incomplete frame for the next read
  for (const frame of frames) {
    // This server sends exactly one `data:` line per event; comment lines (":") are heartbeats.
    const line = frame.split("\n").find((l) => l.startsWith("data: "));
    if (!line) continue;
    const event = JSON.parse(line.slice(6)) as StreamEvent;
    if (event.type === "token") appendToken(event.text);
    else if (event.type === "error") { showError(event.message); break outer; }
    else if (event.type === "done") break outer;
  }
}
```

**Rules:** typed JSON `data:` events, one per frame; keep the leftover buffer across reads; check `response.ok` before reading; abort with `AbortController` when the component unmounts or the user presses Stop. If a server ever sends multi-line `data:` events, join all `data:` lines of a frame before parsing.

### 13.1 Long-running work as jobs

Anything that can take longer than a normal request timeout (multi-call LLM work, document processing, audio generation) runs as a **job**, not as one long request.

```text
POST /api/v1/jobs            → 202 {"id": "...", "status": "queued"}
GET  /api/v1/jobs/{id}       → {"status": "running", "progress": {"step": 3, "total": 10}}
                             → {"status": "done", "result": {...}} | {"status": "error", "error": {...}}
POST /api/v1/jobs/{id}/cancel
```

- **Ownership:** every job is tied to its user; `GET` for another user's job returns 404.
- **Progress:** report steps the user understands ("part 3 of 10"); the UI polls (1–2 s with backoff) or subscribes via SSE.
- **Cancel:** the worker checks a cancel flag between steps and stops spending.
- **Timeouts:** a maximum run time per job; stuck jobs are marked failed, not left "running".
- **Durability:** an in-memory job store only works with **one** instance (e.g. Cloud Run `--max-instances 1`) and loses jobs on restart. With more instances, or when results must survive restarts, keep job state in a database/Redis and run the work in a queue/worker (Cloud Tasks, Celery, RQ, arq).
- **Partial results:** keep completed steps when a later step fails, and report which steps failed.
- **Errors** use the same envelope as §12.1 inside the job's `error` field.

## 14. Testing

### Backend

```python
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

@pytest.mark.asyncio
async def test_health():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.get("/api/v1/health")
    assert r.status_code == 200
```

- Configure pytest-asyncio once (`asyncio_mode = "auto"` in `pyproject.toml`) or use AnyIO's pytest plugin—pick one, do not mix markers.
- Unit-test services with fakes/repos.
- API tests with `httpx.AsyncClient` + ASGI transport.
- Override `Depends` for auth and DB in tests; clear `get_settings` cache when tests change env.
- Assert the error envelope (`code`, `request_id`) for 401/404/422 and an unexpected exception.
- Mark integration tests that need real DB; use transactions or containers.

### Frontend

- MSW handlers matching FastAPI paths and error envelope.
- One E2E smoke path (login → primary action) in CI when feasible.

---

## 15. Deployment and Ops

| Topic | Standard |
|-------|----------|
| Process | Uvicorn/Gunicorn with Uvicorn workers; graceful shutdown |
| Port | Bind `0.0.0.0:$PORT` (Cloud Run / many PaaS) |
| Health | `GET /api/v1/health` (liveness) + optional readiness (DB ping) |
| Config | Env per environment; no prod secrets in images |
| Frontend | Static build to CDN/Firebase Hosting/Cloud Storage; API on separate origin |
| Logs | JSON logs with `request_id`; never log tokens or passwords |
| Migrations | Expand/contract; run before or as init job, not raced by every replica |

```dockerfile
# example
CMD exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}
```

### 15.1 Request ids and structured logs

```python
# app/core/logging.py
import contextvars
import json
import logging
import uuid
from starlette.middleware.base import BaseHTTPMiddleware

request_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("request_id", default=None)

class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        request.state.request_id = rid
        token = request_id_var.set(rid)
        try:
            response = await call_next(request)
        finally:
            request_id_var.reset(token)
        response.headers["X-Request-ID"] = rid
        return response

class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {"severity": record.levelname, "message": record.getMessage(),
                 "logger": record.name, "request_id": request_id_var.get()}
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry)

def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=level, handlers=[handler], force=True)
```

- Accept an incoming `X-Request-ID` only from trusted proxies (or validate its format); otherwise generate one.
- The same id appears in every log line, in the `X-Request-ID` response header, and in error bodies (§12.1).
- `severity` matches Cloud Logging's field name, so levels show correctly on Cloud Run.
- Never log tokens, passwords, API keys or full request bodies with personal data.

### 15.2 CI tooling

| Layer | Required checks |
|-------|-----------------|
| Backend | `ruff check` + `ruff format --check`; `mypy` or `pyright` (strict on new modules); `pytest`; `pip-audit` |
| Frontend | `eslint` (incl. `react-hooks`); `tsc --noEmit`; `vitest`; `prettier --check` (with the Tailwind plugin); `npm audit` (or Dependabot) |
| Both | Lock files committed; OpenAPI types regenerated and diff-checked when schemas change (§12.2) |

---

## 16. Monorepo Layout (optional)

```text
repo/
  apps/
    web/                 # React (Vite or Next)
    api/                 # FastAPI
  packages/
    # optional shared OpenAPI or generated types
  docker-compose.yml     # api + db + mailmock for local
```

Local dev: React dev server proxies `/api` to FastAPI to avoid CORS friction; production uses explicit CORS origins.

---

## 17. Anti-Patterns

| Anti-pattern | Prefer |
|--------------|--------|
| React calling OpenAI/DB with exposed keys | FastAPI mediates |
| Returning raw ORM from routes | Pydantic response models |
| Blocking I/O in `async def` | Async drivers or `to_thread` |
| `allow_origins=["*"]` with credentials | Explicit origin list |
| Ad-hoc `fetch` in every component | Shared API client + Query |
| Silent empty `catch` on UI | User message + log/monitor |
| Giant route modules | Routers + services + repos |
| Index keys on dynamic lists | Stable entity ids |
| Duplicating validation only in React | Pydantic is authoritative; UI mirrors for UX |
| Blocking SDK call inside `async def` | Plain `def` route/dependency, or `asyncio.to_thread` |
| `Settings()` built per request | `@lru_cache` on `get_settings` |
| Error handler only for FastAPI `HTTPException` | Handlers for Starlette `HTTPException`, `RequestValidationError`, and `Exception` |
| Long tokens in `localStorage` | In-memory access token; refresh via cookie / IdP SDK |
| Cookie auth without CSRF protection | `SameSite` + CSRF token |
| `"[DONE]"` string as stream terminator | Typed `done` / `error` events |
| Minutes-long work in one HTTP request | Job + poll/stream + cancel (§13.1) |
| Raw hex / pixel values in classes or inline styles | `@theme` tokens (`bg-brand`, `text-muted`) |
| Class names built by string interpolation (`bg-${c}-500`) | Lookup map of full class names; CSS variables for runtime values |
| Copy-pasted class strings for buttons/cards | Component with `cva` variants + `cn()` |
| `@apply` to recreate a component in CSS | React component; `@apply` only for markup you don't control |
| `outline-none` with no focus style | `focus-visible:outline-*` / ring |
| MUI components next to Tailwind | M3 tokens + our own components on Tailwind (§3.10) |
| Text colour not paired with its surface role (`text-primary` on `bg-primary`) | `on-` pairs: `bg-primary text-on-primary` |
| `fetch` with URLs inside components | Feature api module + hook (§12.3) |
| `<a href>` to a protected file | `fetchBlob` with auth, object URL, revoke (§12.3.5) |
| Mixed casing for the same field (`createdAt` in one place, `created_at` in another) | `snake_case` JSON end to end (§0.2) |
| Abbreviated or colour-named identifiers (`qty`, `--color-orange`) | Spelled-out, role-based names (§0.2) |
| Setting `Content-Type` on `FormData` uploads | Let the browser add the multipart boundary |
| Requests with no timeout or cancel | `AbortSignal.any([signal, AbortSignal.timeout(ms)])` |
| Retrying payment POSTs without a key | `Idempotency-Key` (§10.2) |
| New `httpx.AsyncClient` per request | One client in lifespan, with timeouts |

---

## 18. PR / Merge Checklist

**Cross-cutting**

- [ ] Public API schema change includes TS type / client update  
- [ ] Error codes documented if new; all errors use the envelope with `request_id`  
- [ ] Names follow §0.2 (JSON `snake_case`, role-based tokens, units in numeric names); no published name renamed in place  
- [ ] Authz covered for new resources  
- [ ] Long-running work is a job with progress and cancel  
- [ ] Non-repeatable POSTs accept `Idempotency-Key`  

**React**

- [ ] Strict TS + hooks lint clean  
- [ ] Loading / empty / error states  
- [ ] a11y for new interactive UI  
- [ ] No secrets in client env; tokens not in `localStorage`  
- [ ] Error boundary around new major regions  
- [ ] Styling via Tailwind tokens/components; no new inline styles except runtime values; focus-visible styles present  
- [ ] M3 roles used in on-pairs; type by role (`text-title-large`, …); 48 px touch targets  
- [ ] New API calls go through the feature api module + hook; requests cancel on unmount; downloads revoke object URLs  
- [ ] `tsc --noEmit` and ESLint clean  

**FastAPI**

- [ ] Pydantic in/out for new endpoints  
- [ ] Tests for happy path + 401/404/422 as relevant  
- [ ] No blocking I/O on async routes/dependencies  
- [ ] Settings via env; CORS safe for target env  
- [ ] Outbound calls have timeouts; lists paginated  
- [ ] `ruff`, type check and `pip-audit` clean  

---

## 19. Quick Reference

```tsx
// React — API client sketch (JSON bodies, error envelope, one refresh on 401)
const baseUrl = import.meta.env.VITE_API_BASE_URL;

async function call<T>(method: string, path: string, body?: unknown, init: RequestInit = {}, retried = false): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    method,
    headers: {
      Authorization: `Bearer ${await getToken()}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried && (await refreshSessionOnce())) {
    return call<T>(method, path, body, init, true);     // retry once after a shared refresh
  }
  if (res.status === 401) signOutAndRedirect();          // second 401: give up cleanly
  return parseResponse<T>(res);                          // §12.1
}

export const api = {
  get: <T,>(path: string, init?: RequestInit) => call<T>("GET", path, undefined, init),
  post: <T,>(path: string, body?: unknown, init?: RequestInit) => call<T>("POST", path, body, init),
  put: <T,>(path: string, body?: unknown, init?: RequestInit) => call<T>("PUT", path, body, init),
  del: <T,>(path: string, init?: RequestInit) => call<T>("DELETE", path, undefined, init),
};
```

```python
# FastAPI — router sketch
from fastapi import APIRouter, Depends
router = APIRouter(prefix="/items", tags=["items"])

@router.get("", response_model=list[ItemRead])
async def list_items(user: dict = Depends(get_current_user), svc: ItemService = Depends()):
    return await svc.list_for_user(user["id"])
```

---

## 20. FastAPI Dependency Injection Internals

This section explains **how** FastAPI’s DI works under the hood. Day-to-day rules remain in §8–§8.2; use this when debugging lifecycle, streaming, overrides, or unexpected double sessions.

FastAPI does not ship a separate IoC container. DI is **signature introspection + a recursive solver + `AsyncExitStack` teardown**, wired into Starlette’s request path.

### 20.1 Two phases

| Phase | When | Main pieces |
|-------|------|-------------|
| **Registration** | Import / route definition | `get_dependant()`, `analyze_param()`, build `Dependant` tree (once per route) |
| **Resolution** | Each request | `solve_dependencies()`, run endpoint, close exit stacks |

### 20.2 Registration: the `Dependant` tree

On `@app.get` / router include, FastAPI inspects the endpoint with `inspect` and typed hints and builds a **`Dependant`** graph (`fastapi/dependencies/utils.py`):

1. **`get_dependant(path, call, scope=...)`** creates a node for `call`.
2. **`analyze_param`** classifies each parameter:
   - `Depends` / `Security` → nested `Dependant` (recurse)
   - Path / query / header / cookie / body → extraction metadata
   - `Request`, `Response`, `BackgroundTasks`, `WebSocket` → special flags
3. App- and router-level `dependencies=[Depends(...)]` are **prepended** as parameterless sub-dependants on the route.

Conceptual example:

```text
Dependant(call=create_order)
├── body: OrderCreate
├── dependencies:
│   ├── Dependant(call=get_current_user)
│   │   └── [oauth2_scheme, get_settings]
│   └── Dependant(call=get_db, scope="request")  # generator
```

Classes are callables (construction); instances with `__call__` are callables—hence class dependencies and parameterized permission guards. `Annotated[T, Depends(fn)]` unwraps so checkers see `T` while FastAPI still sees `Depends`.

### 20.3 Resolution: `solve_dependencies`

Per matching request (simplified):

1. Parse body if needed.
2. **`await solve_dependencies(request, dependant, body, ...)`**.
3. On validation errors → 422.
4. **`run_endpoint_function`** with the solved `values`.
5. Build/send response.
6. Exit stacks close (order depends on **scope**).

Inside the solver, for each sub-dependant:

1. **Override** — `call = dependency_overrides.get(call, call)` (does not mutate the shared tree).
2. **Cache** — if `use_cache` and key hit, reuse the value.
3. Else **recurse** to solve that sub-dependant’s tree.
4. **Invoke** `call`:
   - `async def` → `await`
   - sync `def` → may run in a threadpool
   - generator / async generator → enter via the appropriate `AsyncExitStack`, take the first yielded value
5. Store in the per-request cache and `values[param_name]`.

### 20.4 Three exit stacks (lifetime)

Modern FastAPI attaches multiple `AsyncExitStack` instances to the request. Generator teardowns register on the stack selected by **scope**:

| Stack (conceptual) | Closes when | Typical use |
|--------------------|-------------|-------------|
| Middleware stack | Outer ASGI unwind | Broad lifecycle |
| **Request stack** (`fastapi_inner_astack`) | **After** response is sent | Default `yield` / `scope="request"` |
| **Function stack** (`fastapi_function_astack`) | **After** path operation returns, **before** response send | `scope="function"` |

Ordering:

```text
function-scoped teardowns  →  response sent  →  request-scoped teardowns
```

Implications:

- **SSE / StreamingResponse** that still need a DB session or HTTP client while the body streams → keep **`scope="request"`**.
- Release pool connections as soon as the handler returns → **`scope="function"`** (resource is gone before the body fully drains).
- Nested `yield` deps tear down **LIFO** (inner first), like nested `async with`.

### 20.5 Cache and `use_cache`

- Cache is **per request**, not process-wide.
- Default `use_cache=True`: the same dependency callable is solved **once** per request even if it appears in multiple branches (e.g. `get_db` shared by auth and the route → **one** session).
- `use_cache=False`: force a fresh call when the same callable appears twice.

Application singletons (connection pools, clients) belong in **lifespan** / `app.state`; dependencies should **read** them, not recreate them on every request without a clear owner.

### 20.6 Sync vs async call path

| Kind | Behavior |
|------|----------|
| `async def` | Awaited on the event loop |
| Plain `def` | May run in a threadpool so it does not block the loop |
| Sync / async generator | First `yield` value injected; teardown on stack close |

DI does **not** make blocking I/O inside `async def` safe—still use async drivers or `asyncio.to_thread`.

### 20.7 Overrides

```python
app.dependency_overrides[get_db] = override_get_db
# tests...
app.dependency_overrides.clear()
```

Overrides swap the **callable by identity** at solve time. Overriding `get_db` fixes every dependant that needs a session. Always clear overrides after tests so state does not leak.

### 20.8 OpenAPI coupling

Parameters discovered on dependency nodes (shared query models, security schemes) are merged into the path operation’s OpenAPI schema. That is why a shared `pagination` dependency documents `skip`/`limit` on every route that uses it.

### 20.9 End-to-end timeline

```text
App import
  └─ get_dependant(endpoint) → Dependant tree stored on APIRoute

Request
  └─ Middleware …
       └─ open request_stack + function_stack
            └─ solve_dependencies(tree)
            │     overrides → cache → recurse → enter yield gens
            └─ run endpoint(**values)
            └─ build Response
       └─ close function_stack      # scope="function"
       └─ send response body        # streaming still active
       └─ close request_stack       # scope="request"
```

### 20.10 Production rules (internals → practice)

1. One DB session per request: depend on the **same** `get_db` callable; rely on cache.
2. Streaming that uses request-scoped resources: **`scope="request"`** (default for `yield`).
3. Early pool return when the handler does not stream from that resource: **`scope="function"`**.
4. Tests: override callables by identity; clear overrides after.
5. Process-wide resources: lifespan + `app.state`, thin deps to read them.
6. Do not invoke `Depends(...)` as a runtime factory—it is a registration/solve marker. Advanced tooling may call `get_dependant` / `solve_dependencies` deliberately; application code should not.

### 20.11 One-sentence model

**At import time FastAPI compiles each route into a `Dependant` DAG; at request time it evaluates that DAG with a per-request cache and registers generator teardowns on either a function-scoped or request-scoped `AsyncExitStack`.**

---

## 21. Team Addenda and Existing Code

Team addenda may pin Next.js vs Vite, SQLAlchemy vs alternatives, and the exact auth provider (Firebase Auth, Auth0, custom JWT). Bump the version when those defaults change.

**Applying this standard to existing code.** Projects that predate it (for example JavaScript instead of TypeScript, no React Query, Firestore instead of SQL, routes not under `/api/v1`) should record, in a short addendum:

| Rule group | Existing code | New code |
|------------|---------------|----------|
| Security (§3.5, §3.8, §11), secrets, authz, error envelope (§12.1), no blocking I/O in `async def` (§9) | **Required now** | Required |
| Jobs for long work (§13.1), timeouts (§9.1), idempotency (§10.2), request ids (§15.1) | Fix when the area is touched | Required |
| TypeScript, React Query, `/api/v1` prefix, routers → services → repositories layout | Not required; migrate opportunistically | Required for new modules where practical |
| Tailwind (§3.9) | Migrate component by component (§3.9.10) | Required |
| Material Design 3 (§3.10) | Adopt with the Tailwind migration: generate the scheme from the current brand colour first | Required. A project may choose MUI **instead of** Tailwind only as a recorded exception |
| End-to-end path (§12.3) | New endpoints and touched features follow it | Required |
| Naming (§0.2) | Keep existing published names (API fields, Firestore collections, storage paths such as `Book Review/…`, env vars); rename only through a migration | Required |

Record each deliberate exception (what, why, until when) so reviewers do not re-litigate it on every PR.

*Version history — 1.6: added §0.2 Naming conventions (Python/FastAPI, HTTP API, TypeScript/React, styles, data/storage/config, tests, general rules). 1.5: added §3.10 Material Design 3 on Tailwind (colour roles, type scale, shape, elevation, motion, state layers, window size classes, components, icons) and §12.3 React ↔ FastAPI end to end (worked example, generated types, uploads with progress, downloads, cancellation and timeouts, dev proxy and base URLs, layer rules); `ApiError` carries `request_id`; CORS exposes `Content-Disposition`. 1.4: added §3.9 Styling with Tailwind CSS v4 (setup, tokens, `cn()`/variants, dynamic classes, layout, accessibility, dark mode, `@apply` rules, tooling, migration). 1.3: fixed cross-references; corrected sync/async rules (§8, §9); full error envelope (§12.1); cached settings; `max_concurrency` pitfalls; SSE disconnects, typed events, heartbeats; added client auth storage, error boundaries, outbound HTTP, pagination, idempotency, CSRF, security headers, uploads, long-running jobs, request ids/JSON logs, CI tooling, and the existing-code addendum.*
