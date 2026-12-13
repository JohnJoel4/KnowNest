-- KnowNest initial schema.
-- Everything lives in the dedicated "kn" schema, which no auto-generated REST
-- layer exposes. pgvector is installed into the "extensions" schema.

create extension if not exists pgcrypto;
create extension if not exists citext;
create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create schema if not exists kn;

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

create table kn.users (
  id              uuid primary key default gen_random_uuid(),
  email           citext not null unique,
  password_hash   text not null,
  display_name    text not null default '',
  role            text not null default 'user' check (role in ('user', 'admin')),
  status          text not null default 'active' check (status in ('active', 'suspended')),
  theme           text not null default 'system' check (theme in ('system', 'light', 'dark')),
  failed_logins   integer not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now()
);

create table kn.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references kn.users(id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  user_agent    text not null default ''
);
create index sessions_user_idx on kn.sessions(user_id);
create index sessions_expires_idx on kn.sessions(expires_at);

/* ------------------------------------------------------------------ */
/* Workspaces (tenants)                                                */
/* ------------------------------------------------------------------ */

create table kn.workspaces (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  description        text not null default '',
  category           text not null default 'other',
  instructions       text not null default '',
  default_provider   text,
  default_model      text,
  created_by         uuid references kn.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table kn.workspace_members (
  workspace_id  uuid not null references kn.workspaces(id) on delete cascade,
  user_id       uuid not null references kn.users(id) on delete cascade,
  role          text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on kn.workspace_members(user_id);

-- Provider keys belong to a workspace (the business), never to the browser.
create table kn.provider_credentials (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references kn.workspaces(id) on delete cascade,
  provider           text not null,
  ciphertext         text not null,
  iv                 text not null,
  auth_tag           text not null,
  key_version        integer not null default 1,
  key_hint           text not null,
  status             text not null default 'unverified' check (status in ('valid', 'invalid', 'unverified')),
  last_error         text,
  last_validated_at  timestamptz,
  models             jsonb not null default '[]'::jsonb,
  created_by         uuid references kn.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (workspace_id, provider)
);

/* ------------------------------------------------------------------ */
/* Knowledge                                                           */
/* ------------------------------------------------------------------ */

create table kn.knowledge_bases (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references kn.workspaces(id) on delete cascade,
  name                text not null,
  description         text not null default '',
  embedding_provider  text,
  embedding_model     text,
  index_version       integer not null default 1,
  created_by          uuid references kn.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index knowledge_bases_ws_idx on kn.knowledge_bases(workspace_id);

create table kn.collections (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references kn.workspaces(id) on delete cascade,
  kb_id         uuid not null references kn.knowledge_bases(id) on delete cascade,
  name          text not null,
  created_at    timestamptz not null default now(),
  unique (kb_id, name)
);

create table kn.documents (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references kn.workspaces(id) on delete cascade,
  kb_id                  uuid not null references kn.knowledge_bases(id) on delete cascade,
  collection_id          uuid references kn.collections(id) on delete set null,
  title                  text not null,
  source_type            text not null check (source_type in ('upload', 'manual')),
  file_name              text,
  file_type              text not null,
  size_bytes             integer not null default 0,
  checksum               text not null,
  status                 text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  stage                  text not null default 'queued',
  progress               integer not null default 0 check (progress between 0 and 100),
  error                  text,
  warnings               jsonb not null default '[]'::jsonb,
  metadata               jsonb not null default '{}'::jsonb,
  char_count             integer not null default 0,
  chunk_count            integer not null default 0,
  embedded               boolean not null default false,
  version                integer not null default 1,
  attempts               integer not null default 0,
  processing_started_at  timestamptz,
  processed_at           timestamptz,
  created_by             uuid references kn.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index documents_kb_idx on kn.documents(kb_id, created_at desc);
create index documents_ws_status_idx on kn.documents(workspace_id, status);

-- Original bytes, kept so documents can be reprocessed or re-indexed.
create table kn.document_files (
  document_id  uuid primary key references kn.documents(id) on delete cascade,
  data         bytea not null
);

-- Cleaned, extracted text shown in the document preview.
create table kn.document_texts (
  document_id  uuid primary key references kn.documents(id) on delete cascade,
  content      text not null
);

create table kn.chunks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references kn.workspaces(id) on delete cascade,
  kb_id         uuid not null references kn.knowledge_bases(id) on delete cascade,
  document_id   uuid not null references kn.documents(id) on delete cascade,
  ord           integer not null,
  content       text not null,
  heading       text not null default '',
  page_from     integer,
  page_to       integer,
  char_start    integer not null default 0,
  token_count   integer not null default 0,
  flagged       boolean not null default false,
  tsv           tsvector generated always as (to_tsvector('english', heading || ' ' || content)) stored,
  embedding     extensions.vector(1536),
  created_at    timestamptz not null default now()
);
create index chunks_doc_idx on kn.chunks(document_id, ord);
create index chunks_kb_idx on kn.chunks(kb_id);
create index chunks_tsv_idx on kn.chunks using gin(tsv);
create index chunks_embedding_idx on kn.chunks using hnsw (embedding extensions.vector_cosine_ops);

/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */

create table kn.conversations (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references kn.workspaces(id) on delete cascade,
  kb_id            uuid references kn.knowledge_bases(id) on delete set null,
  user_id          uuid not null references kn.users(id) on delete cascade,
  title            text not null default 'New chat',
  title_generated  boolean not null default false,
  archived         boolean not null default false,
  scope            jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now()
);
create index conversations_user_idx on kn.conversations(workspace_id, user_id, archived, last_message_at desc);

create table kn.messages (
  id               uuid primary key default gen_random_uuid(),
  seq              bigserial not null,
  conversation_id  uuid not null references kn.conversations(id) on delete cascade,
  workspace_id     uuid not null references kn.workspaces(id) on delete cascade,
  user_id          uuid not null references kn.users(id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null default '',
  intent           text not null default 'ask',
  provider         text,
  model            text,
  status           text not null default 'complete' check (status in ('complete', 'streaming', 'stopped', 'error')),
  error            text,
  sources          jsonb not null default '[]'::jsonb,
  retrieval        jsonb not null default '{}'::jsonb,
  answered         boolean,
  input_tokens     integer,
  output_tokens    integer,
  latency_ms       integer,
  created_at       timestamptz not null default now()
);
create index messages_conversation_idx on kn.messages(conversation_id, seq);
create index messages_ws_time_idx on kn.messages(workspace_id, created_at desc);

/* ------------------------------------------------------------------ */
/* Usage, audit and abuse protection                                   */
/* ------------------------------------------------------------------ */

create table kn.usage_records (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references kn.workspaces(id) on delete cascade,
  user_id             uuid references kn.users(id) on delete set null,
  conversation_id     uuid references kn.conversations(id) on delete set null,
  document_id         uuid references kn.documents(id) on delete set null,
  provider            text not null,
  model               text not null,
  kind                text not null check (kind in ('chat', 'title', 'embed', 'query', 'validate')),
  success             boolean not null,
  error_code          text,
  input_tokens        integer,
  output_tokens       integer,
  estimated_cost_usd  numeric(14, 8),
  latency_ms          integer,
  created_at          timestamptz not null default now()
);
create index usage_ws_time_idx on kn.usage_records(workspace_id, created_at desc);

create table kn.audit_logs (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid references kn.workspaces(id) on delete cascade,
  actor_id      uuid references kn.users(id) on delete set null,
  action        text not null,
  target_type   text,
  target_id     uuid,
  detail        jsonb not null default '{}'::jsonb,
  ip_hash       text,
  created_at    timestamptz not null default now()
);
create index audit_ws_time_idx on kn.audit_logs(workspace_id, created_at desc);

create table kn.rate_limits (
  bucket        text not null,
  window_start  timestamptz not null,
  count         integer not null default 0,
  primary key (bucket, window_start)
);

create table kn.security_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references kn.users(id) on delete set null,
  event       text not null,
  ip_hash     text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index security_events_time_idx on kn.security_events(created_at desc);

revoke all on schema kn from public;
