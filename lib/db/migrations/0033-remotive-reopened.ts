import type { Migration } from "../migrate"

export const remotiveReopened: Migration = {
  id: "0033-remotive-reopened",
  sql: `
update jobs j set closed_at = null
where j.source = 'remotive' and j.closed_at is not null
  and not exists (
    select 1 from jobs other where other.group_key = j.group_key and other.id <> j.id
  );
`,
}
