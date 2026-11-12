import type { Migration } from "../migrate"

// The unique rule on (kind, subject_id) does not stop two general threads, because their subject is null and
// nulls never count as equal. This index does.
export const oneGeneralThread: Migration = {
  id: "0004-one-general-thread",
  sql: /* sql */ `
create unique index threads_one_general on threads (kind) where kind = 'general';
`,
}
