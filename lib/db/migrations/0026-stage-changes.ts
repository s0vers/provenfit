import type { Migration } from "../migrate"

export const stageChanges: Migration = {
  id: "0026-stage-changes",
  sql: `
create table stage_changes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications (id) on delete cascade,
  stage text not null
    check (stage in ('reviewed', 'written', 'applied', 'interview', 'offer', 'rejected')),
  changed_at timestamptz default now()
);
create index stage_changes_application on stage_changes (application_id);

insert into stage_changes (application_id, stage, changed_at)
select a.id, proven.stage, null
from applications a
cross join lateral unnest(case a.stage
  when 'offer' then array['applied', 'interview', 'offer']
  when 'interview' then array['applied', 'interview']
  else array[a.stage]
end) as proven(stage);

create function record_stage_change() returns trigger language plpgsql as $$
begin
  insert into stage_changes (application_id, stage) values (new.id, new.stage);
  return new;
end
$$;

create trigger stage_changed after insert on applications
  for each row execute function record_stage_change();
create trigger stage_moved after update of stage on applications
  for each row when (old.stage is distinct from new.stage) execute function record_stage_change();
`,
}
