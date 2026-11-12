import "server-only"

import { Client, Pool, type PoolClient } from "pg"

import { EMBEDDING_DIMENSIONS } from "@/lib/embedding-config"

/**
 * One table per thing Provenfit knows. Vectors live next to the rows they describe, so hybrid search,
 * repost detection, and the embedding cache are each a single indexed query.
 */
const SCHEMA = `
create extension if not exists vector;

create table if not exists profile (
  id smallint primary key default 1 check (id = 1),
  profile jsonb not null,
  preferences jsonb not null,
  resume_file_name text not null default '',
  embedding_model text not null,
  built_at timestamptz not null default now()
);

create table if not exists chunks (
  id text primary key,
  kind text not null,
  title text not null,
  header text not null,
  context text not null default '',
  text text not null,
  experience_index int,
  embedding vector(${EMBEDDING_DIMENSIONS}) not null,
  tsv tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', header || ' ' || context), 'B') ||
    setweight(to_tsvector('english', text), 'C')
  ) stored
);
alter table chunks add column if not exists status text not null default 'confirmed';
alter table chunks add column if not exists source text not null default 'resume';
alter table chunks add column if not exists note text not null default '';
alter table chunks add column if not exists content_hash text not null default '';
alter table chunks add column if not exists embedding_model text not null default '';
alter table chunks add column if not exists created_at timestamptz not null default now();
alter table chunks add column if not exists updated_at timestamptz not null default now();
create index if not exists chunks_embedding_hnsw on chunks using hnsw (embedding vector_cosine_ops);

create table if not exists chunk_events (
  id bigserial primary key,
  chunk_id text not null,
  action text not null,
  source text not null,
  reason text not null default '',
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists chunk_events_chunk on chunk_events (chunk_id, id desc);

create table if not exists sources (
  hash text not null,
  kind text not null,
  file_name text not null,
  extracted jsonb not null,
  read_at timestamptz not null default now(),
  primary key (hash, kind)
);

create table if not exists chat_conversations (
  id text primary key,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists chat_messages (
  id bigserial primary key,
  role text not null,
  content jsonb not null,
  created_at timestamptz not null default now()
);
alter table chat_messages add column if not exists conversation_id text;
-- Messages from before conversations existed become one conversation, so nothing said earlier is lost.
insert into chat_conversations (id, title, created_at, updated_at)
  select 'earlier', 'Earlier conversation', min(created_at), max(created_at)
  from chat_messages where conversation_id is null having count(*) > 0
  on conflict (id) do nothing;
update chat_messages set conversation_id = 'earlier' where conversation_id is null;
create index if not exists chat_messages_conversation on chat_messages (conversation_id, id);
create index if not exists chunks_tsv_gin on chunks using gin (tsv);

create table if not exists jobs (
  id text primary key,
  memory_key text not null,
  content_hash text not null,
  source text not null,
  posting jsonb not null,
  embedding vector(${EMBEDDING_DIMENSIONS}) not null,
  requirements jsonb,
  shown boolean not null default false,
  first_seen_at timestamptz,
  last_seen_at timestamptz,
  times_seen int not null default 0,
  last_run_id text,
  score int,
  application_id text,
  fetched_at timestamptz not null default now()
);
alter table jobs add column if not exists embedding_model text not null default '';
create index if not exists jobs_embedding_hnsw on jobs using hnsw (embedding vector_cosine_ops);
create index if not exists jobs_memory_key on jobs (memory_key) where shown;
create index if not exists jobs_content_hash on jobs (content_hash);
alter table jobs add column if not exists posting_check jsonb;
-- Replaces ats_keywords, whose lists lost terms such as React to quotes taken from the reworded requirements.
alter table jobs add column if not exists ats_terms jsonb;
alter table jobs add column if not exists verdict text check (verdict in ('applied', 'ignored', 'unfit'));
alter table jobs add column if not exists verdict_at timestamptz;
alter table jobs add column if not exists verdict_note text;

-- Whether the career facts show an ATS keyword, by normalized term and a hash of the facts the check read. The
-- answer does not depend on the posting, so each term is asked once per version of the facts. An empty evidence
-- id records that no fact shows it.
create table if not exists ats_support (
  facts_hash text not null,
  term text not null,
  evidence text not null,
  created_at timestamptz not null default now(),
  primary key (facts_hash, term)
);

create table if not exists runs (
  id text primary key,
  created_at timestamptz not null,
  status text not null,
  doc jsonb not null
);

create table if not exists daily_search (
  id int primary key default 1 check (id = 1),
  enabled boolean not null,
  criteria jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists ats_boards (
  ats text not null,
  slug text not null,
  name text not null,
  checked_at timestamptz,
  job_count int,
  error text,
  primary key (ats, slug)
);

create table if not exists ats_postings (
  id text primary key,
  ats text not null,
  slug text not null,
  company text not null,
  title text not null,
  location text not null,
  remote boolean not null,
  url text not null,
  posted_at text not null,
  description text
);
create index if not exists ats_postings_board on ats_postings (ats, slug);

create table if not exists search_plan (
  id int primary key default 1 check (id = 1),
  plan jsonb not null
);

create table if not exists applications (
  id text primary key,
  run_id text not null,
  created_at timestamptz not null,
  doc jsonb not null
);

create table if not exists llm_calls (
  id bigserial primary key,
  run_id text,
  purpose text not null,
  provider text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  web_searches int not null default 0,
  latency_ms int not null,
  ok boolean not null,
  error text,
  created_at timestamptz not null default now()
);
alter table llm_calls add column if not exists cache_write_tokens int not null default 0;
alter table llm_calls add column if not exists web_searches int not null default 0;
create index if not exists llm_calls_run on llm_calls (run_id);

-- Long work that runs detached from the request. kind is checked by TypeScript, so a new kind needs no migration.
create table if not exists tasks (
  id text primary key,
  kind text not null,
  -- What the task works on, and what it locks: 'search', 'knowledge', 'application:<id>', 'posting:<jobId>', 'paste:<hash>'.
  subject text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed', 'cancelled')),
  input jsonb not null default '{}',
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  finished_at timestamptz,
  deadline_at timestamptz not null,
  cancel_requested_at timestamptz
);
-- One live task per subject. A second start on the same subject gets the live task's id instead.
create unique index if not exists tasks_one_live_per_subject on tasks (subject) where status = 'running';
create index if not exists tasks_subject on tasks (subject, created_at desc);

create table if not exists task_events (
  task_id text not null references tasks (id) on delete cascade,
  seq int not null,
  type text not null,
  payload jsonb not null default '{}',
  at timestamptz not null default now(),
  primary key (task_id, seq)
);

-- The claim check's verdict on one passage, so a passage checked before against the same facts is not sent again.
-- facts_hash covers the facts and the check's prompt; passage_hash covers the passage's kind and normalized text.
create table if not exists claim_verdicts (
  facts_hash text not null,
  passage_hash text not null,
  unsupported jsonb not null,
  model text not null,
  checked_at timestamptz not null default now(),
  primary key (facts_hash, passage_hash)
);

-- A posting's review, by a hash of the posting as the review reads it and a hash of the facts, schema and model it
-- was judged against. A search serves it instead of reviewing the posting again.
create table if not exists judgements (
  facts_hash text not null,
  posting_hash text not null,
  judgement jsonb not null,
  judged_at timestamptz not null default now(),
  primary key (facts_hash, posting_hash)
);

alter table llm_calls add column if not exists task_id text;
create index if not exists llm_calls_task on llm_calls (task_id);
alter table runs add column if not exists task_id text;
`

const globalForDb = globalThis as unknown as {
  provenfitPool?: Pool
  provenfitSchema?: Promise<void>
  provenfitSchemaSql?: string
}

const connectionString = () =>
  process.env.DATABASE_URL ??
  "postgres://provenfit:provenfit@localhost:7587/provenfit"

function pool() {
  if (!globalForDb.provenfitPool) {
    globalForDb.provenfitPool = new Pool({
      connectionString: connectionString(),
      max: 10,
    })
    // An idle connection dies when Postgres restarts. Without a listener that error is uncaught and takes
    // the process down; with one, the pool drops the connection and opens a new one on the next query.
    globalForDb.provenfitPool.on("error", (error) =>
      console.warn(`Postgres dropped an idle connection: ${error.message}`)
    )
  }
  return globalForDb.provenfitPool
}

/** Node socket errors and the Postgres codes for "not accepting connections" and "password failed". */
const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "ETIMEDOUT",
  "57P03",
  "28P01",
])

/** Applied once per process, and again when a hot reload brings a changed schema. */
function ready() {
  if (globalForDb.provenfitSchemaSql !== SCHEMA)
    globalForDb.provenfitSchema = undefined
  globalForDb.provenfitSchemaSql = SCHEMA
  globalForDb.provenfitSchema ??= pool()
    .query(SCHEMA)
    .then(() => undefined)
    .catch((error: Error & { code?: string }) => {
      globalForDb.provenfitSchema = undefined
      throw new Error(
        CONNECTION_CODES.has(error.code ?? "")
          ? `Cannot reach Postgres (${error.message}). Start it with: docker compose up -d`
          : `Schema setup failed: ${error.message}`
      )
    })
  return globalForDb.provenfitSchema
}

export async function query<T>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  await ready()
  const result = await pool().query(text, params)
  return result.rows as T[]
}

export async function transaction<T>(
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  await ready()
  const client = await pool().connect()
  try {
    await client.query("begin")
    const value = await work(client)
    await client.query("commit")
    client.release()
    return value
  } catch (error) {
    // A dead connection fails the rollback too. The original error is the one worth reporting, and a
    // connection that could not roll back is destroyed instead of going back to the pool.
    const rolledBack = await client.query("rollback").then(
      () => true,
      () => false
    )
    client.release(rolledBack ? undefined : (error as Error))
    throw error
  }
}

/**
 * A connection of its own, outside the pool, for a session that must outlive one query, such as one holding an
 * advisory lock. The caller ends it.
 */
export async function ownConnection() {
  await ready()
  const client = new Client({ connectionString: connectionString() })
  await client.connect()
  return client
}

/** pgvector's text form. */
export const toVector = (v: number[]) => `[${v.join(",")}]`
export const fromVector = (v: string) => JSON.parse(v) as number[]
