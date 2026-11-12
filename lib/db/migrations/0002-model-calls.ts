import type { Migration } from "../migrate"

// Every model call is recorded here, so cost has one source: a task's cost is the sum of its calls.
export const modelCalls: Migration = {
  id: "0002-model-calls",
  sql: /* sql */ `
create table model_calls (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tier text not null check (tier in ('smart', 'mid', 'fast')),
  model text not null,
  task_id uuid references tasks (id) on delete set null,
  unattended boolean not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(10, 4),
  error text,
  created_at timestamptz not null default now()
);
create index model_calls_created on model_calls (created_at);

alter table tasks drop column cost_usd;
`,
}
