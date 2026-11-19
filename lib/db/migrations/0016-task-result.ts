import type { Migration } from "../migrate"

export const taskResult: Migration = {
  id: "0016-task-result",
  sql: `
alter table tasks add column result jsonb;
`,
}
