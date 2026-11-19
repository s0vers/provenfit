import type { Migration } from "../migrate"

export const noTrace: Migration = {
  id: "0020-no-trace",
  sql: `
alter table tasks drop column trace;
`,
}
