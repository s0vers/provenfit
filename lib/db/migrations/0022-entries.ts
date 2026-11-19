import type { Migration } from "../migrate"

export const entries: Migration = {
  id: "0022-entries",
  sql: `
create table entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('summary', 'skills', 'role', 'project', 'education')),
  position integer not null,
  title text not null,
  organisation text not null default '',
  place text not null default '',
  starts text not null default '',
  ends text not null default '',
  link text not null default '',
  document_id uuid references documents (id) on delete cascade,
  hidden boolean not null default false
);
create index entries_document on entries (document_id);

alter table chunks add column entry_id uuid references entries (id) on delete set null;
create index chunks_entry on chunks (entry_id);

-- A resume stored before entries existed is read once more for them, when the user gives it again; one read
-- since is not, even when its model gave none.
alter table documents add column entries_read boolean not null default false;
alter table documents alter column entries_read set default true;
`,
}
