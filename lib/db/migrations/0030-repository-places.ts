import type { Migration } from "../migrate"

export const repositoryPlaces: Migration = {
  id: "0030-repository-places",
  sql: `
with placed as (
  select e.id, e.kind, e.position, e.hidden,
         coalesce(d.collection = 'github', false) and e.kind = 'project' as repository
  from entries e left join documents d on d.id = e.document_id
),
anchor as (
  select coalesce(
    (select max(position) from placed where not repository and not hidden and kind = 'project'),
    (select max(position) from placed
      where not repository and not hidden and kind in ('summary', 'skills', 'role')),
    -1) as at
),
ordered as (
  select id, (row_number() over (
    order by case when repository then (select at from anchor) else position end,
             repository, position, id) - 1)::int as next
  from placed
)
update entries e set position = ordered.next from ordered
where e.id = ordered.id and e.position <> ordered.next;
`,
}
