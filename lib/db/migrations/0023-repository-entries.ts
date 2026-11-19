import type { Migration } from "../migrate"

export const repositoryEntries: Migration = {
  id: "0023-repository-entries",
  sql: `
with repositories as (
  select distinct on (lower(d.name)) d.id, d.name, d.added_at
  from documents d
  where d.collection = 'github' and d.name like '%/%'
    and exists (select 1 from chunks c
                join documents same on same.id = c.document_id
                where lower(same.name) = lower(d.name) and same.collection = 'github'
                  and c.retired_at is null and c.entry_id is null)
  order by lower(d.name), d.added_at desc
),
made as (
  insert into entries (kind, position, title, link, document_id)
  select 'project',
         (select coalesce(max(position) + 1, 0) from entries)
           + row_number() over (order by r.added_at, r.id) - 1,
         split_part(r.name, '/', 2),
         'https://github.com/' || r.name,
         r.id
  from repositories r
  returning id, document_id
)
update chunks c set entry_id = made.id
from made
join documents repository on repository.id = made.document_id
join documents same on lower(same.name) = lower(repository.name) and same.collection = 'github'
where c.document_id = same.id and c.entry_id is null;
`,
}
