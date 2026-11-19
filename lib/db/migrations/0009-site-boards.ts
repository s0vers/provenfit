import type { Migration } from "../migrate"

export const siteBoards: Migration = {
  id: "0009-site-boards",
  sql: `
alter table boards drop constraint boards_system_check;
alter table boards
  add constraint boards_system_check check (system in ('greenhouse', 'lever', 'ashby', 'site'));
`,
}
