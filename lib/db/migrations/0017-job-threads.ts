import type { Migration } from "../migrate"

// A job has a chat of its own, made the first time the user discusses it, with the job as its subject. The kind
// was "match" when a conversation was planned per match; nothing ever made one, so none is lost by the rename,
// and the unique rule on (kind, subject_id) already keeps it to one chat per job.
export const jobThreads: Migration = {
  id: "0017-job-threads",
  sql: /* sql */ `
delete from threads where kind = 'match';
alter table threads drop constraint threads_kind_check;
alter table threads
  add constraint threads_kind_check check (kind in ('job', 'question', 'learning', 'report', 'general'));
`,
}
