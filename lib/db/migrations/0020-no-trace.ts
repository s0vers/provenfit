import type { Migration } from "../migrate"

// A turn's record is its messages: they survive a failure, a stop and a restart, and a turn is taken again from
// them. Nothing ever wrote a task's trace, so a second record would only have to be kept in step with the first.
export const noTrace: Migration = {
  id: "0020-no-trace",
  sql: /* sql */ `
alter table tasks drop column trace;
`,
}
