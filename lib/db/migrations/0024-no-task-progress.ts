import type { Migration } from "../migrate"

export const noTaskProgress: Migration = {
  id: "0024-no-task-progress",
  sql: `
alter table tasks drop column progress;
`,
}
