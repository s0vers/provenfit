import type { Migration } from "../migrate"

// A task that reports into no chat, as adding a job from the Jobs page does, writes no message for its result
// to live in. It keeps what it made here instead, so a page opened later can show it.
export const taskResult: Migration = {
  id: "0016-task-result",
  sql: /* sql */ `
alter table tasks add column result jsonb;
`,
}
