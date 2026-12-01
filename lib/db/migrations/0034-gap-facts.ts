import type { Migration } from "../migrate"

export const gapFacts: Migration = {
  id: "0034-gap-facts",
  sql: String.raw`
create function pg_temp.gap_fact(requirement text) returns text language plpgsql as $$
declare
  t text := regexp_replace(
    regexp_replace(regexp_replace(btrim(requirement), '\s+', ' ', 'g'), '[.?!]+$', ''),
    '^(minimum(\s+of)?|min\.?|at\s+least|over|more\s+than)\s+(?=\d)', '', 'i');
  m text[];
  what text;
begin
  m := regexp_match(t, '^(\d+(?:\s*(?:-|–|to)\s*\d+)?\+?)\s*(?:\+\s*)?years?(?:\s+of)?(?:\s+(?:professional|hands-on|relevant|commercial|industry))?(?:\s+experience)?(?:\s+(with|in|using|of))?(?:\s+(.+))?$', 'i');
  if m is not null then
    what := regexp_replace(m[3], '\s+experience$', '', 'i');
    if what is null then return 'Has ' || m[1] || ' years of experience'; end if;
    return 'Has ' || m[1] || ' years of experience '
      || case when lower(m[2]) = 'in' then 'in' else 'with' end || ' ' || what;
  end if;
  m := regexp_match(t, '^based in (.+)$', 'i');
  if m is not null then return 'Is based in ' || m[1]; end if;
  if t ~* '\y(proficiency|fluency)\y'
     and t !~* '^(knowledge|understanding|familiarity|proficiency|fluency|expertise)\y'
    then return 'Has ' || case
      when lower(split_part(t, ' ', 1)) = any (string_to_array(
        'advanced basic business conversational excellent fluent full good high native professional strong '
        || 'verbal working written', ' '))
      then lower(left(t, 1)) || substr(t, 2) else t end; end if;
  if lower(split_part(t, ' ', 1)) = any (string_to_array(
    'assume build collaborate communicate contribute create debug define deliver deploy develop ensure establish '
    || 'identify implement improve maintain manage mentor migrate optimize prioritize solve take translate '
    || 'troubleshoot write', ' '))
     and split_part(t, ' ', 2) <> '' and lower(split_part(t, ' ', 2)) <> 'of'
    then return 'Can ' || lower(left(t, 1)) || substr(t, 2); end if;
  return null;
end
$$;

create temporary table worded on commit drop as
select c.id, c.document_id, c.collection, c.embedding, pg_temp.gap_fact(substring(d.name from 14)) as fact
from chunks c join documents d on d.id = c.document_id
where d.origin = 'question' and c.retired_at is null
  and c.text = 'Has worked with ' || substring(d.name from 14);

delete from worded where fact is null;

update chunks set retired_at = now() where id in (select id from worded);

insert into chunks (document_id, collection, text, embedding, replaces)
select document_id, collection, fact, embedding, id from worded;

update jobs set review_stale = true
where review is not null
  and exists (select 1 from jsonb_array_elements(review->'requirements') one,
                            jsonb_array_elements(one->'evidence') cited
              where (cited->>'factId')::uuid in (select id from worded));

update applications set stale = true
where exists (select 1 from worded old
              where jsonb_path_exists(jsonb_build_array(resume, cv, cover_letter), '$.**.factId ? (@ == $id)',
                                      jsonb_build_object('id', old.id::text)));

drop function pg_temp.gap_fact(text);
`,
}
