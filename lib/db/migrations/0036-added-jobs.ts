import type { Migration } from "../migrate"

export const addedJobs: Migration = {
  id: "0036-added-jobs",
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

with owners as (
  select distinct on (group_key) group_key, id from jobs
  where group_key is not null
  order by group_key, closed_at is not null, first_seen_at, id
),
latest as (
  select group_key, max(added_at) as at from jobs
  where group_key is not null group by group_key having max(added_at) is not null
)
update jobs j set added_at = latest.at
from owners, latest
where j.id = owners.id and owners.group_key = latest.group_key;

update jobs j set added_at = null
where j.group_key is not null and j.added_at is not null
  and j.id not in (select distinct on (group_key) id from jobs where group_key is not null
                   order by group_key, closed_at is not null, first_seen_at, id);

create index jobs_added on jobs (added_at desc) where added_at is not null;
`,
}
