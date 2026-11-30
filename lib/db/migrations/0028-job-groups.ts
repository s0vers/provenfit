import type { Migration } from "../migrate"

export const jobGroups: Migration = {
  id: "0028-job-groups",
  sql: `
alter table jobs add column group_key text;
create index jobs_group_key on jobs (group_key);
`,
}
