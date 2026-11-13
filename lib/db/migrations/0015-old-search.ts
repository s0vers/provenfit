import type { Migration } from "../migrate"

// A job the user added was filed under a search of its own, "Added by you", which looked nowhere and only held
// those jobs. A job needs no search now, so that search goes, and with it only the record that it held them:
// their reviews and applications are already on the jobs. An added job is pinned, as one is from now on, so it
// stays listed however old it gets. A search of the user's own with that name, which looks somewhere, stays.
export const oldSearch: Migration = {
  id: "0015-old-search",
  sql: /* sql */ `
alter table jobs add column pinned_at timestamptz;
update jobs set pinned_at = first_seen_at where source = 'pasted';
delete from searches where name = 'Added by you' and jsonb_array_length(criteria->'sources') = 0;
`,
}
