import type { Migration } from "../migrate"

// A reply or an import runs as a task that reports into one conversation. The link lets a page that is opened
// while the task is still running find it and show its progress.
export const taskThread: Migration = {
  id: "0007-task-thread",
  sql: /* sql */ `
alter table tasks add column thread_id uuid references threads (id) on delete cascade;
`,
}
