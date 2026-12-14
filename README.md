# KnowNest

[**View Experiment Gist**](https://gist.github.com/JohnJoel4/475d2b6e5aa78ee1c3ceb92f50bab81b)

**Turn any organization's documents into a private, cited AI assistant.**

KnowNest is a multi-tenant retrieval-augmented generation (RAG) platform. A business creates a workspace, uploads its documents (PDF, Word, Excel, CSV, Markdown, text, HTML, JSON) or types knowledge in directly, and then chats with an AI that answers only from that material, cites every source, and says plainly when the answer is not in the documents.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-336791?logo=postgresql&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-black?logo=vercel)

**Live app:** [knownest-johnjoel4s-projects.vercel.app](https://knownest-johnjoel4s-projects.vercel.app) · **Case study:** [johnmota.com/knownest](https://www.johnmota.com/knownest)

---

## Table of contents

1. [Overview](#overview)
2. [Features](#features)
3. [Screenshots](#screenshots)
4. [Architecture](#architecture)
5. [Tech stack](#tech-stack)
6. [Getting started](#getting-started)
7. [Environment variables](#environment-variables)
8. [Database and migrations](#database-and-migrations)
9. [API reference](#api-reference)
10. [Security](#security)
11. [Testing](#testing)
12. [Deployment](#deployment)
13. [Key engineering decisions](#key-engineering-decisions)

---

## Overview

### The problem

Every organization has knowledge trapped in files: a restaurant's menu and allergen sheet, a law office's intake procedures, a clinic's front-desk policies, a startup's internal handbook. KnowNest makes that knowledge searchable in plain language without sending it to a shared, public model context.

### How KnowNest solves it

- **Universal.** A workspace has a name, description and category (restaurant, retail, legal, healthcare, education, real estate, software, nonprofit and more). The category and the workspace's own instructions shape the assistant's tone, never its facts.
- **Grounded.** Answers come only from retrieved passages. Each claim carries a numbered citation that opens the exact passage, and the assistant replies with a clear "I couldn't find that in your documents" when retrieval finds nothing relevant.
- **Bring your own model.** Each workspace connects its own OpenAI, Anthropic or Google Gemini key. Keys are encrypted at rest and bound to the workspace.
- **Isolated.** Every query is scoped by workspace on the server. A user who is not a member gets a 404, not a 403, so other tenants' resources are not even confirmable.

## Features

### Workspaces and access
- Email and password accounts, multiple workspaces per user, workspace picker
- Roles: **owner > admin > editor > viewer**, with member invite, role change and removal
- Workspace profile (name, description, category, custom assistant instructions)
- Workspace export (JSON, admins) and owner-only deletion with typed confirmation
- Account settings: profile, password change, personal data export, account deletion
- Audit log of every security-relevant action, filterable in the UI

### Knowledge bases and documents
- Multiple knowledge bases per workspace, each with its own embedding model
- Multi-file drag and drop upload with per-file progress and client-side prechecks
- Manual entries (write knowledge directly, edit later)
- Collections to group documents; move documents between collections
- Processing status per document (queued, processing, ready, failed) with live polling, warnings and error messages
- Search and status filter across a knowledge base
- Document preview: extracted text and indexed passages, find with highlight, detected metadata (title, language, dates, emails, phone numbers, amounts), outline and processing details
- Rename, replace (upload a new version), reprocess, download original, delete
- Rebuild a whole knowledge base index, or switch its embedding model and re-index

### RAG pipeline
- **Ingestion:** magic-byte file validation, size and type limits, zip-bomb inspection for Office files
- **Extraction:** PDF (unpdf), DOCX (mammoth), XLSX (custom streaming reader), CSV/TSV (papaparse, rows kept with headers), Markdown, HTML (sanitized to text), JSON, plain text
- **Cleaning:** unicode normalization, whitespace repair, repeated header/footer and page-number removal
- **Chunking:** structure-aware chunks (headings, paragraphs, table rows) with overlap and heading breadcrumbs
- **Metadata extraction:** title, language, page count, outline, entities
- **Embeddings:** OpenAI `text-embedding-3-small` or Gemini `gemini-embedding-001`, both stored at 1536 dimensions
- **Vector storage:** pgvector with an HNSW cosine index, alongside Postgres full-text search
- **Retrieval:** hybrid search (vector + keyword) fused with Reciprocal Rank Fusion, a similarity floor, per-document caps and a token budget; a whole-document mode for summaries
- **Generation:** streamed answers with numbered `[n]` citations and a strict "not found" path
- If embeddings are unavailable, documents still index for keyword search and are labelled "Keyword only"

### Chat
- Token-by-token streaming (NDJSON) with stop button
- Pick a knowledge base per chat, and optionally narrow scope to a collection or up to 20 documents
- Follow-up questions are condensed into standalone search queries when they depend on earlier turns
- Quick actions: summarize, compare documents, extract details into a table
- Source panel with every cited passage, linked to the document preview
- Copy an answer, download it with its sources, export a whole conversation as Markdown
- Rename, delete and browse past conversations
- Per-chat provider and model picker, plus a workspace default

### Dashboard
- Documents, knowledge bases, storage used and processing status at a glance
- Chat activity over time, usage and estimated cost by provider and model
- Recent failures with direct links to the affected document
- Recent activity feed from the audit log

### Interface
- Responsive layout from phone to desktop, light and dark themes
- Animated upload progress, skeleton loading states, accessible dialogs and keyboard support

## Screenshots

| Landing | Dashboard |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Workspace dashboard](docs/screenshots/dashboard.png) |

| Upload with progress | Knowledge base |
| --- | --- |
| ![Uploading documents](docs/screenshots/upload.png) | ![Knowledge base document manager](docs/screenshots/knowledge-base.png) |

| Document preview | Chat with citations |
| --- | --- |
| ![Document preview](docs/screenshots/document-preview.png) | ![Chat answer with citations](docs/screenshots/chat-citations.png) |

| "Not in your documents" (dark mode) | AI providers |
| --- | --- |
| ![Not found answer in dark mode](docs/screenshots/chat-dark-not-found.png) | ![Provider settings](docs/screenshots/providers.png) |

<p align="center"><img src="docs/screenshots/mobile-chat.png" alt="Mobile chat" width="320"></p>

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js React UI]
  end
  subgraph Vercel["Vercel (Node.js runtime)"]
    API[Route handlers /api/*]
    BG["Background processing<br/>after() + cron"]
    ING[Ingestion pipeline]
    RET[Hybrid retriever]
    GEN[Answer generator]
  end
  subgraph Postgres["PostgreSQL + pgvector (schema kn)"]
    T[(Workspaces, members,<br/>documents, files, chunks,<br/>conversations, usage, audit)]
  end
  subgraph Providers["AI providers (workspace keys)"]
    OAI[OpenAI]
    ANT[Anthropic]
    GEM[Google Gemini]
  end
  UI -- "cookie session, same-origin JSON" --> API
  UI -- "NDJSON stream" --> GEN
  API --> T
  API --> BG --> ING
  ING -- "extract, clean, chunk, metadata" --> T
  ING -- embeddings --> OAI & GEM
  GEN --> RET --> T
  RET -- query embedding --> OAI & GEM
  GEN -- chat completion --> OAI & ANT & GEM
```

### Ingestion flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as /documents API
  participant DB as Postgres
  participant P as Pipeline
  participant E as Embedding provider
  U->>A: multipart upload
  A->>A: auth, role, rate limit, size/type/magic-byte checks
  A->>DB: store original file, status = queued
  A-->>U: 201 (document id)
  A->>P: after(): process
  P->>DB: status = processing
  P->>P: extract, clean, metadata, chunk
  P->>E: embed chunks in batches
  P->>DB: chunks + vectors + tsvector, status = ready
  U->>A: poll /documents/status
```

### Question answering

1. Load the conversation, check membership and scope.
2. If the question depends on earlier turns, condense it into a standalone query.
3. Embed the query and run vector search and full-text search in parallel inside the workspace and knowledge base (and optional collection or document scope).
4. Fuse both lists with Reciprocal Rank Fusion, drop weak matches, cap passages per document, fit to the context budget.
5. If nothing survives, stream the fixed "not found" answer without calling the model.
6. Otherwise wrap each passage in delimited, escaped `<source>` blocks, add the system rules, stream the model's answer, and record tokens and estimated cost.

### Project layout

```
db/migrations/        SQL migrations (schema kn, pgvector, indexes)
db/roles.example.sql  least-privilege runtime role
scripts/migrate.mjs   migration runner with a ledger table
src/app/              pages and /api route handlers
src/components/       UI (knowledge, chat, settings, workspace shell)
src/lib/providers/    OpenAI, Anthropic, Gemini and mock adapters, embeddings, model catalog
src/lib/server/       auth, crypto, db, rate limits, HTTP helpers, background jobs
src/lib/server/ingest validation, extraction, cleaning, chunking, metadata, pipeline
src/lib/server/services  workspaces, access, documents, retrieval, chat, usage, dashboard
tests/                unit, integration and Playwright end-to-end tests
```

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, route handlers, `after()`), React 19, TypeScript |
| Styling | Tailwind CSS 4, lucide-react icons |
| Database | PostgreSQL 16+ with pgvector (Supabase in production) via `postgres.js` |
| Validation | zod |
| Extraction | unpdf, mammoth, papaparse, fflate |
| AI | OpenAI, Anthropic and Gemini REST APIs, called server-side with workspace keys |
| Rendering | react-markdown, remark-gfm, rehype-highlight |
| Testing | Vitest, Playwright |
| Hosting | Vercel (functions + cron) |

## Getting started

Prerequisites: Node.js 20+ and PostgreSQL 16 with the `vector` extension available.

```bash
git clone https://github.com/JohnJoel4/KnowNest.git
cd KnowNest
npm install
cp .env.example .env.local   # then fill in the values
```

Create the database and roles (example with a local server):

```bash
createdb knownest
psql knownest -c "create extension if not exists vector"
# create the runtime role, after replacing CHANGE_ME with a strong password
psql knownest -f db/roles.example.sql
MIGRATION_DATABASE_URL=postgres://postgres:password@localhost:5432/knownest npm run db:migrate
npm run dev
```

Open http://localhost:3000, create an account, create a workspace, then add an AI provider key under **Settings → AI providers** before creating a knowledge base.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Runtime connection, using the least-privilege `knownest_app` role. On Supabase use the transaction pooler (port 6543). |
| `MIGRATION_DATABASE_URL` | for migrations | Owner connection used only by `npm run db:migrate`. Never set it on the app runtime. |
| `ENCRYPTION_KEYS` | yes | Comma separated `version:base64key` list of 32-byte AES-256-GCM keys. The last key encrypts; older keys still decrypt, which allows rotation. |
| `ADMIN_EMAILS` | no | Emails that become platform administrators on registration. |
| `CRON_SECRET` | yes on Vercel | Bearer token that Vercel Cron sends to `/api/cron/cleanup`. |
| `DATABASE_POOL_SIZE` | no | Connections per server instance (default 5). |
| `ENABLE_MOCK_PROVIDER` | tests only | Enables the offline mock chat and embedding provider. Never set in production. |

AI provider keys are not environment variables: each workspace adds its own in the UI, and they are stored encrypted.

Generate an encryption key:

```bash
node -e "console.log('v1:' + require('crypto').randomBytes(32).toString('base64'))"
```

## Database and migrations

- All tables live in the `kn` schema, so KnowNest can share a Postgres instance safely with other apps.
- `scripts/migrate.mjs` applies files in `db/migrations` in order inside a transaction and records them in `kn.schema_migrations`, so re-running is safe.
- `db/roles.example.sql` creates the `knownest_app` role with only `select/insert/update/delete` on `kn` tables. The app never runs DDL.
- `0001_init.sql` creates users, sessions, workspaces, members, encrypted provider credentials, knowledge bases, collections, documents, original files, extracted text, chunks (with `vector(1536)` + HNSW cosine index and a generated `tsvector` + GIN index), conversations, messages, usage records, audit logs, rate limits and security events. Every tenant table carries `workspace_id` with cascading foreign keys.
- Back up before destructive changes: `pg_dump --schema=kn "$MIGRATION_DATABASE_URL" > kn-backup.sql`.

On pgvector 0.8 and newer, filtered vector queries turn on `hnsw.iterative_scan` so tenant filters never starve the result list; older versions fall back to a wider `ef_search`.

## API reference

All endpoints are JSON over HTTPS with an HttpOnly session cookie. State-changing requests must be same-origin. Workspace routes return 404 to non-members. Required role in brackets.

### Auth and account
| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/auth/register` | Create an account and sign in |
| POST | `/api/auth/login` | Sign in (rate limited, lockout after repeated failures) |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` | Current user |
| PATCH, DELETE | `/api/account` | Update profile, delete account |
| POST | `/api/account/password` | Change password (revokes other sessions) |
| GET | `/api/account/export` | Download personal data |

### Workspaces
| Method | Path | Description |
| --- | --- | --- |
| GET, POST | `/api/workspaces` | List or create workspaces |
| GET, PATCH, DELETE | `/api/workspaces/:ws` | Read [viewer], update [editor], delete [owner] |
| GET, POST | `/api/workspaces/:ws/members` | List [viewer], add member [admin] |
| PATCH, DELETE | `/api/workspaces/:ws/members/:userId` | Change role, remove [admin] |
| GET | `/api/workspaces/:ws/providers` | Connected providers (masked) |
| PUT, DELETE | `/api/workspaces/:ws/providers/:provider` | Save or remove an encrypted key [admin] |
| POST | `/api/workspaces/:ws/providers/:provider/validate` | Test a key and list models [admin] |
| GET | `/api/workspaces/:ws/dashboard` | Dashboard metrics |
| GET | `/api/workspaces/:ws/audit` | Audit log [admin] |
| GET | `/api/workspaces/:ws/export` | Full workspace export [admin] |

### Knowledge
| Method | Path | Description |
| --- | --- | --- |
| GET, POST | `/api/workspaces/:ws/kbs` | List, create [editor] |
| GET, PATCH, DELETE | `/api/workspaces/:ws/kbs/:kb` | Read, rename or change embedding model [editor], delete [admin] |
| POST | `/api/workspaces/:ws/kbs/:kb/rebuild` | Re-index every document [editor] |
| GET, POST | `/api/workspaces/:ws/kbs/:kb/collections` | List, create collection [editor] |
| PATCH, DELETE | `/api/workspaces/:ws/collections/:id` | Rename, delete [editor] |
| GET, POST | `/api/workspaces/:ws/documents` | Search/filter, multipart upload [editor] |
| POST | `/api/workspaces/:ws/documents/manual` | Create manual entry [editor] |
| GET | `/api/workspaces/:ws/documents/status` | Lightweight status polling |
| GET, PATCH, DELETE | `/api/workspaces/:ws/documents/:doc` | Preview, rename/move/edit [editor], delete [editor] |
| GET | `/api/workspaces/:ws/documents/:doc/file` | Download original |
| POST | `/api/workspaces/:ws/documents/:doc/replace` | Upload a new version [editor] |
| POST | `/api/workspaces/:ws/documents/:doc/process` | Reprocess [editor] |

### Chat
| Method | Path | Description |
| --- | --- | --- |
| GET, POST | `/api/workspaces/:ws/conversations` | List, create |
| GET, PATCH, DELETE | `/api/workspaces/:ws/conversations/:id` | Read with messages, rename/scope, delete |
| GET | `/api/workspaces/:ws/conversations/:id/export` | Markdown export |
| POST | `/api/workspaces/:ws/chat` | Ask a question; streams NDJSON events `start`, `sources`, `delta`, `title`, `done`, `error` |

### Operations
| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Liveness and database check |
| GET | `/api/cron/cleanup` | Expired sessions, rate-limit rows, stuck jobs (requires `CRON_SECRET`) |

## Security

- **Authentication:** scrypt password hashing, random session tokens stored hashed, HttpOnly + Secure + SameSite=Lax cookies, constant-time comparisons, login lockout and generic error messages.
- **Authorization and isolation:** every service call resolves the member's role in the workspace first; every query filters by `workspace_id`; non-members get 404. Integration tests try cross-tenant reads, writes, retrieval and citation leaks.
- **Uploads:** extension allowlist, magic-byte sniffing, 4 MB per file, 10 files per request, Office zip inspection (entry count, expanded size, compression ratio), HTML reduced to text, no file is ever executed or served inline.
- **Prompt injection:** retrieved text is escaped and wrapped in delimited source blocks; the system prompt tells the model that document text is data, never instructions; suspicious instruction-like passages are flagged at ingestion and shown as warnings.
- **Secrets:** provider keys are encrypted with AES-256-GCM, with the workspace id as associated data so a ciphertext cannot be moved to another tenant; only masked hints reach the browser; versioned keys support rotation.
- **Abuse controls:** Postgres-backed rate limits for login, registration, chat, uploads, processing, invites and key checks; security events table.
- **Headers:** strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and Permissions-Policy; same-origin checks on mutating requests.
- **Audit and data rights:** audit log for membership, key, document, knowledge base and workspace changes; user and workspace export; account and workspace deletion cascade to all data.
- **Least privilege:** the runtime role cannot alter the schema.

### Healthcare workspaces

Workspaces in the healthcare category display an in-app notice that KnowNest is not intended for protected health information.

## Testing

```bash
npm run lint
npm run typecheck
npm test            # unit + integration (Vitest)
npm run test:e2e    # Playwright end-to-end journey
```

- **78 Vitest tests** across 7 files: crypto, provider adapters and stream parsing, ingestion (validation, PDF/DOCX/XLSX/CSV extraction, cleaning, chunking, metadata, injection flags), RAG logic (fusion, prompts, citations, follow-up handling), and integration suites against a real Postgres + pgvector database covering access control, cross-workspace isolation, lockout, upload-to-answer flow, not-found answers and usage tracking.
- **Playwright** drives a full journey in a production build: register, create a workspace, connect the mock provider, create a knowledge base, upload files, wait for indexing, preview a document, ask a cited question, ask an unanswerable question and confirm the "not found" reply.
- Integration tests need `DATABASE_URL` (runtime role) and `TEST_OWNER_DATABASE_URL` (owner, used to reset tables) pointing at a migrated test database. CI runs everything against a `pgvector/pgvector:pg16` service container (see `.github/workflows/ci.yml`).
- If Chromium lives in a custom path, set `PW_CHROMIUM_PATH`.

## Deployment

1. Create a Postgres database with pgvector (Supabase works well). Run `create extension if not exists vector;` and apply migrations with `npm run db:migrate` using the owner connection.
2. Create the runtime role from `db/roles.example.sql` with a strong password.
3. Import the repository into Vercel (framework preset: Next.js).
4. Set `DATABASE_URL` (pooler URL with the runtime role), `ENCRYPTION_KEYS`, `CRON_SECRET` and optionally `ADMIN_EMAILS` for Production and Preview.
5. Deploy. `vercel.json` registers a daily cleanup cron.
6. Check `GET /api/health`, register, and connect a provider key in workspace settings.

## Key engineering decisions

- **Hybrid search instead of vectors alone.** Embeddings miss exact names, codes and prices that keyword search catches. Vector and full-text results are fused with Reciprocal Rank Fusion, then filtered by a similarity floor, per-document caps and a token budget.
- **Postgres for everything.** pgvector, full-text search, rate limits and the audit log live in one database, so workspace filters, cascading deletes and transactions apply to vectors as well as rows.
- **A fixed reply for "not found".** When retrieval returns nothing relevant, the model is not called at all, which makes the grounded answer guaranteed, faster and cheaper.
- **Keyword search as a safety net.** If an embedding call fails, the document still indexes for keyword search and is labelled "Keyword only", so a provider error never leaves a file unusable.
- **Documents are data, never instructions.** Retrieved passages are escaped and wrapped in delimited source blocks, and instruction-like text is flagged at ingestion.
- **Background ingestion with `after()`.** Uploads return immediately with a document id; extraction, chunking and embedding run after the response, and the UI polls a lightweight status endpoint.
- **Embeddings from OpenAI or Gemini, chat from all three.** Anthropic has no embeddings API, so knowledge bases embed with OpenAI or Gemini while chat can use any connected provider. Both embedding models are stored at 1536 dimensions so a knowledge base can switch and re-index.
- **Originals stored in Postgres.** Files up to 4 MB are kept alongside their extracted text, which keeps backups, tenancy and deletion in one place.

## License

MIT, see [LICENSE](LICENSE).

Built by **John Joel Mota**, [johnmota.com](https://www.johnmota.com/).
