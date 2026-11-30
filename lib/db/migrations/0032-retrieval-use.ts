import type { Migration } from "../migrate"

export const retrievalUse: Migration = {
  id: "0032-retrieval-use",
  sql: `
create table retrievals (
  id uuid primary key default gen_random_uuid(),
  site text not null check (site in ('chat', 'requirement')),
  text text not null,
  found uuid[] not null,
  sent smallint not null,
  used uuid[] not null default '{}',
  later uuid[] not null default '{}',
  job_id uuid references jobs (id) on delete set null,
  thread_id uuid references threads (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp()
);
create index retrievals_created on retrievals (created_at);
create index messages_review_job on messages ((result->>'jobId')) where result->>'kind' = 'review_job';

alter table learnings add column kind text not null default 'job' check (kind in ('job', 'retrieval'));
alter table learnings add column fact_ids uuid[] not null default '{}';
alter table learnings add column support integer not null default 0;
create unique index learnings_retrieval_fact on learnings ((fact_ids[1])) where kind = 'retrieval';

create table spelling_suggestions (
  node_key text not null,
  phrase text not null,
  support integer not null,
  state text not null default 'suggested' check (state in ('suggested', 'added', 'dismissed')),
  primary key (node_key, phrase)
);

alter table questions add column asked_in_chats uuid[] not null default '{}';

create table retrieval_cases (
  id uuid primary key default gen_random_uuid(),
  site text not null check (site in ('chat', 'requirement')),
  text text not null,
  wrong uuid[] not null,
  needed uuid[] not null default '{}',
  job_id uuid references jobs (id) on delete set null,
  created_at timestamptz not null default now()
);
`,
}
