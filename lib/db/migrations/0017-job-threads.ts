import type { Migration } from "../migrate"

export const jobThreads: Migration = {
  id: "0017-job-threads",
  sql: `
delete from threads where kind = 'match';
alter table threads drop constraint threads_kind_check;
alter table threads
  add constraint threads_kind_check check (kind in ('job', 'question', 'learning', 'report', 'general'));
`,
}
