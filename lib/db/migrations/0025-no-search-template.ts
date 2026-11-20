import type { Migration } from "../migrate"

export const noSearchTemplate: Migration = {
  id: "0025-no-search-template",
  sql: `
alter table searches drop column template;
`,
}
