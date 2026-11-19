import type { Migration } from "../migrate"

export const taskThread: Migration = {
  id: "0007-task-thread",
  sql: `
alter table tasks add column thread_id uuid references threads (id) on delete cascade;
`,
}
