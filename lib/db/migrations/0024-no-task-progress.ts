import type { Migration } from "../migrate"

// The daily run wrote its report here and nothing ever read it: a report worth reading goes into a chat of its
// own, and a turn's steps are told to the conversation as they happen.
export const noTaskProgress: Migration = {
  id: "0024-no-task-progress",
  sql: /* sql */ `
alter table tasks drop column progress;
`,
}
