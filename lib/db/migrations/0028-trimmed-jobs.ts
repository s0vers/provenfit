import type { Migration } from "../migrate"

export const trimmedJobs: Migration = {
  id: "0028-trimmed-jobs",
  sql: `
alter table jobs alter column embedding drop not null;
`,
}
