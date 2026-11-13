import type { Migration } from "../migrate"

// An application is for a job, not for the search that found it, so a job has one. Where a job found by two
// searches had two, they become one: the stage of the one changed last, each document with its claim check and
// ATS result from the newest that has it, the newest interview prep, and stale if either was.
export const jobApplications: Migration = {
  id: "0013-job-applications",
  sql: /* sql */ `
alter table applications add column job_id uuid references jobs (id) on delete cascade;
update applications set job_id = matches.job_id from matches where matches.id = applications.match_id;

create temporary table merged on commit drop as
select job_id,
  (array_agg(id order by updated_at desc, id))[1] as keep,
  (array_agg(stage order by updated_at desc, id))[1] as stage,
  max(updated_at) as updated_at,
  min(created_at) as created_at,
  (array_agg(resume order by updated_at desc) filter (where resume is not null))[1] as resume,
  (array_agg(claim_check->'resume' order by updated_at desc) filter (where resume is not null))[1]
    as resume_check,
  (array_agg(ats_result->'resume' order by updated_at desc) filter (where resume is not null))[1]
    as resume_ats,
  (array_agg(cv order by updated_at desc) filter (where cv is not null))[1] as cv,
  (array_agg(claim_check->'cv' order by updated_at desc) filter (where cv is not null))[1] as cv_check,
  (array_agg(ats_result->'cv' order by updated_at desc) filter (where cv is not null))[1] as cv_ats,
  (array_agg(cover_letter order by updated_at desc) filter (where cover_letter is not null))[1]
    as cover_letter,
  (array_agg(claim_check->'cover_letter' order by updated_at desc)
     filter (where cover_letter is not null))[1] as cover_letter_check,
  (array_agg(interview_prep order by updated_at desc) filter (where interview_prep is not null))[1]
    as interview_prep,
  bool_or(stale) as stale
from applications group by job_id having count(*) > 1;

update applications set
  stage = merged.stage,
  updated_at = merged.updated_at,
  created_at = merged.created_at,
  resume = merged.resume,
  cv = merged.cv,
  cover_letter = merged.cover_letter,
  claim_check = nullif(jsonb_strip_nulls(jsonb_build_object(
    'resume', merged.resume_check, 'cv', merged.cv_check, 'cover_letter', merged.cover_letter_check)),
    '{}'::jsonb),
  ats_result = nullif(jsonb_strip_nulls(jsonb_build_object(
    'resume', merged.resume_ats, 'cv', merged.cv_ats)), '{}'::jsonb),
  interview_prep = merged.interview_prep,
  stale = merged.stale
from merged where applications.id = merged.keep;

delete from applications using merged
where applications.job_id = merged.job_id and applications.id <> merged.keep;

alter table applications alter column job_id set not null;
alter table applications add constraint applications_job_id_key unique (job_id);
alter table applications drop column match_id;
`,
}
