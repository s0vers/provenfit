import type { Migration } from "../migrate"

export const oneRunningTask: Migration = {
  id: "0010-one-running-task",
  sql: `
update tasks set state = 'failed', error = 'Provenfit restarted before this finished.', finished_at = now()
where state = 'running';
create unique index tasks_one_running on tasks (thread_id) where state = 'running';
`,
}
