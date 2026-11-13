import type { Migration } from "../migrate"

// "Not a fit" is said about a job, not about the search that found it, so once said it holds in every search.
// Feedback on a match whose search was deleted points at nothing, since nothing held it to the match, and goes.
// A job told off in two searches keeps one verdict, the newest, with the newest reason given in either; a
// learning made from the other is pointed at the one kept. Nothing reads a match by its own id after this.
export const jobFeedback: Migration = {
  id: "0014-job-feedback",
  sql: /* sql */ `
alter table feedback drop constraint feedback_subject_kind_check;

delete from feedback
where subject_kind = 'match' and not exists (select 1 from matches where matches.id = feedback.subject_id);
update feedback set subject_kind = 'job', subject_id = matches.job_id
from matches where feedback.subject_kind = 'match' and matches.id = feedback.subject_id;

create temporary table verdicts on commit drop as
select subject_id as job_id,
  (array_agg(id order by created_at desc, id desc))[1] as keep,
  (array_agg(reason order by created_at desc, id desc) filter (where reason is not null))[1] as reason
from feedback where subject_kind = 'job' and verdict = 'unfit'
group by subject_id having count(*) > 1;

update feedback set reason = verdicts.reason from verdicts where feedback.id = verdicts.keep;
update learnings set feedback_id = verdicts.keep
from feedback, verdicts
where learnings.feedback_id = feedback.id and feedback.subject_kind = 'job' and feedback.verdict = 'unfit'
  and feedback.subject_id = verdicts.job_id;
delete from feedback using verdicts
where feedback.subject_kind = 'job' and feedback.verdict = 'unfit' and feedback.subject_id = verdicts.job_id
  and feedback.id <> verdicts.keep;

alter table feedback
  add constraint feedback_subject_kind_check check (subject_kind in ('job', 'fact', 'line'));
create index feedback_subject on feedback (subject_kind, subject_id);

alter table matches drop column id;
`,
}
