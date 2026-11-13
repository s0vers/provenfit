import type { Migration } from "../migrate"

// A company that runs its own careers page, on none of the hosted systems, is a board too: its system is
// "site" and its slug is the careers page's address.
export const siteBoards: Migration = {
  id: "0009-site-boards",
  sql: /* sql */ `
alter table boards drop constraint boards_system_check;
alter table boards
  add constraint boards_system_check check (system in ('greenhouse', 'lever', 'ashby', 'site'));
`,
}
