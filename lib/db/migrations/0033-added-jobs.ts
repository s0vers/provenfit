import type { Migration } from "../migrate"

export const addedJobs: Migration = {
  id: "0033-added-jobs",
  sql: String.raw`
alter table jobs add column added_at timestamptz;

update jobs set added_at = first_seen_at where source = 'pasted';

with added as (
  select (t.result->>'jobId')::uuid as job_id, t.created_at from tasks t
  where t.kind = 'add_job' and t.result ? 'jobId'
  union all
  select (link->>'jobId')::uuid, t.created_at
  from tasks t, jsonb_array_elements(t.result->'links') as link
  where t.kind = 'add_job' and t.result ? 'links' and link ? 'jobId'
)
update jobs j set added_at = greatest(j.added_at, latest.at)
from (select job_id, max(created_at) as at from added group by job_id) as latest
where j.id = latest.job_id;

create index jobs_added on jobs (added_at desc) where added_at is not null;
`,
}
