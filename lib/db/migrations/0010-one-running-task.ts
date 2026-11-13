import type { Migration } from "../migrate"

// One reply per conversation at a time. Checking for a running task and then starting one let two sends that
// arrived together both pass the check, so the database holds the rule. Rows left running by a process that
// stopped are closed first, as `runningTask` closes them, or the index could not be built.
export const oneRunningTask: Migration = {
  id: "0010-one-running-task",
  sql: /* sql */ `
update tasks set state = 'failed', error = 'Provenfit restarted before this finished.', finished_at = now()
where state = 'running';
create unique index tasks_one_running on tasks (thread_id) where state = 'running';
`,
}
