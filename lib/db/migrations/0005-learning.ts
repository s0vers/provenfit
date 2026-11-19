import type { Migration } from "../migrate"

export const learning: Migration = {
  id: "0005-learning",
  sql: `
alter table learnings add column direction text not null default 'avoid'
  check (direction in ('avoid', 'prefer'));
alter table learnings add column terms text[] not null default '{}';
alter table matches add column note text;
`,
}
