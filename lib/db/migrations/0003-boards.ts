import type { Migration } from "../migrate"

// Company job boards and the jobs each lists. A listing is only a title and a place; its description is fetched
// when a search keeps it, so reading thousands of boards stays cheap.
export const boards: Migration = {
  id: "0003-boards",
  sql: /* sql */ `
create table boards (
  system text not null check (system in ('greenhouse', 'lever', 'ashby')),
  slug text not null,
  name text not null,
  connected boolean not null default false,
  checked_at timestamptz,
  job_count integer,
  error text,
  primary key (system, slug)
);

create table board_postings (
  system text not null,
  slug text not null,
  job_id text not null,
  title text not null,
  location text not null,
  remote boolean not null,
  url text not null,
  posted_at text not null,
  description text,
  primary key (system, slug, job_id),
  foreign key (system, slug) references boards (system, slug) on delete cascade
);
`,
}
