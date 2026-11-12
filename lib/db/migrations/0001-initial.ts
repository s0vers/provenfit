import type { Migration } from "../migrate"

// vector(768) is the size of nomic-embed-text-v1.5, the local embedding model. A different size needs a new migration.
export const initial: Migration = {
  id: "0001-initial",
  sql: /* sql */ `
create extension if not exists vector;

create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  collection text not null check (collection in ('profile', 'resume', 'github', 'other')),
  origin text not null,
  name text not null,
  content_hash text not null,
  added_at timestamptz not null default now(),
  unique (collection, content_hash)
);

create table chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents (id) on delete cascade,
  collection text not null check (collection in ('profile', 'resume', 'github', 'other')),
  text text not null,
  embedding vector(768) not null,
  search tsvector generated always as (to_tsvector('english', text)) stored,
  replaces uuid references chunks (id),
  retired_at timestamptz,
  created_at timestamptz not null default now()
);
create index chunks_embedding on chunks using hnsw (embedding vector_cosine_ops);
create index chunks_search on chunks using gin (search);
create index chunks_document on chunks (document_id);

create table searches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  criteria jsonb not null,
  daily boolean not null default true,
  template text not null,
  created_at timestamptz not null default now()
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  external_id text not null,
  url text not null,
  title text not null,
  company text not null,
  location text,
  posting jsonb not null,
  embedding vector(768) not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (source, external_id)
);
create index jobs_embedding on jobs using hnsw (embedding vector_cosine_ops);

create table matches (
  id uuid primary key default gen_random_uuid(),
  search_id uuid not null references searches (id) on delete cascade,
  job_id uuid not null references jobs (id) on delete cascade,
  rank real not null,
  review jsonb,
  reviewed_at timestamptz,
  stale boolean not null default false,
  created_at timestamptz not null default now(),
  unique (search_id, job_id)
);

create table applications (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references matches (id) on delete cascade,
  stage text not null default 'reviewed'
    check (stage in ('reviewed', 'written', 'applied', 'interview', 'offer', 'rejected')),
  resume jsonb,
  cv jsonb,
  cover_letter jsonb,
  claim_check jsonb,
  ats_result jsonb,
  stale boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table questions (
  id uuid primary key default gen_random_uuid(),
  requirement text not null unique,
  asked_by integer not null,
  answer text check (answer in ('yes', 'no')),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

create table feedback (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('match', 'fact', 'line')),
  subject_id uuid not null,
  verdict text not null,
  reason text,
  created_at timestamptz not null default now()
);

create table learnings (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid references feedback (id) on delete set null,
  statement text not null,
  state text not null default 'proposed' check (state in ('proposed', 'approved', 'declined')),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('match', 'question', 'learning', 'report', 'general')),
  subject_id uuid,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, subject_id)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads (id) on delete cascade,
  role text not null check (role in ('user', 'agent')),
  text text not null,
  result jsonb,
  created_at timestamptz not null default now()
);
create index messages_thread on messages (thread_id, created_at);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  state text not null default 'queued' check (state in ('queued', 'running', 'done', 'failed', 'cancelled')),
  progress jsonb,
  trace jsonb,
  cost_usd numeric(10, 4) not null default 0,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
`,
}
