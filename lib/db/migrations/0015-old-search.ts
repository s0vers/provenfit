import type { Migration } from "../migrate"

export const oldSearch: Migration = {
  id: "0015-old-search",
  sql: `
alter table jobs add column pinned_at timestamptz;
update jobs set pinned_at = first_seen_at where source = 'pasted';
delete from searches where name = 'Added by you' and jsonb_array_length(criteria->'sources') = 0;
`,
}
