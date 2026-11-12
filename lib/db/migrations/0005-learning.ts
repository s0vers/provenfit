import type { Migration } from "../migrate"

// A learning acts on ranking through words: a posting that mentions one of its terms is ranked lower or higher.
// That needs no model at ranking time and lets the list say exactly why a posting moved, which `note` holds.
export const learning: Migration = {
  id: "0005-learning",
  sql: /* sql */ `
alter table learnings add column direction text not null default 'avoid'
  check (direction in ('avoid', 'prefer'));
alter table learnings add column terms text[] not null default '{}';
alter table matches add column note text;
`,
}
