import type { Migration } from "../migrate"

export const oneGeneralThread: Migration = {
  id: "0004-one-general-thread",
  sql: `
create unique index threads_one_general on threads (kind) where kind = 'general';
`,
}
