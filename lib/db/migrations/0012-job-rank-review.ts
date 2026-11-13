import type { Migration } from "../migrate"

// Rank and review describe a job, not the search that found it: nothing in ranking reads a search, and a review
// reads only the posting and the facts. A job found by two searches had two ranks and could be paid for twice.
// Each job keeps its best rank and its newest review. `posted_at` is the date the posting states, or the day it
// was first seen when it states none or states a day not yet come; a new row with no date is first seen now.
export const jobRankReview: Migration = {
  id: "0012-job-rank-review",
  sql: /* sql */ `
alter table jobs
  add column rank real not null default 0,
  add column note text,
  add column review jsonb,
  add column reviewed_at timestamptz,
  add column review_stale boolean not null default false,
  add column posted_at timestamptz not null default now();

update jobs set rank = best.rank, note = best.note
from (select distinct on (job_id) job_id, rank, note from matches
      order by job_id, rank desc, created_at) best
where best.job_id = jobs.id;

update jobs set review = newest.review, reviewed_at = newest.reviewed_at, review_stale = newest.stale
from (select distinct on (job_id) job_id, review, reviewed_at, stale from matches
      where review is not null order by job_id, reviewed_at desc nulls last, created_at desc) newest
where newest.job_id = jobs.id;

-- A posting's own date is text from a board. One that does not read as a time leaves the day it was seen.
create function pg_temp.stated_time(value text) returns timestamptz language plpgsql as $$
begin
  return value::timestamptz;
exception when others then
  return null;
end $$;

update jobs set posted_at = coalesce(
  (select stated from (select pg_temp.stated_time(posting->>'postedAt') as stated) read
   where posting->>'postedAt' ~ '^\\d{4}-\\d{2}-\\d{2}' and stated <= first_seen_at),
  first_seen_at);

alter table matches drop column rank, drop column note, drop column review, drop column reviewed_at,
  drop column stale;
`,
}
