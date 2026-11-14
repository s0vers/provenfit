import type { Migration } from "../migrate"

// The profile map is rebuilt from the facts whenever they change, so map_nodes and map_node_facts are only ever
// output. The user's changes to the map live apart in map_names, as input to every build, so a build never
// loses them. map_build holds the hash of what the last build read, so a refresh can tell it has nothing to do.
export const profileMap: Migration = {
  id: "0018-profile-map",
  sql: /* sql */ `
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
