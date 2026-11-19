import type { Migration } from "../migrate"

export const profileMap: Migration = {
  id: "0018-profile-map",
  sql: `
create table map_names (
  key text primary key,
  name text,
  spellings text[],
  hidden boolean not null default false
);

create table map_nodes (
  key text primary key,
  kind text not null check (kind in ('skill', 'tool', 'project', 'role', 'certification', 'personal')),
  name text not null,
  cluster text not null,
  spellings text[] not null,
  gist text not null,
  hidden boolean not null
);

create table map_node_facts (
  node_key text not null references map_nodes (key) on delete cascade,
  fact_id uuid not null references chunks (id) on delete cascade,
  primary key (node_key, fact_id)
);
create index on map_node_facts (fact_id);

create table map_build (
  one boolean primary key default true check (one),
  hash text not null,
  built_at timestamptz not null
);
`,
}
