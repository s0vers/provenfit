import type { Migration } from "../migrate"

// A yes to a gap question used to save the posting's words as they stood: "Has Project experience using AWS, as
// the user confirmed when asked." It now saves a statement about the user, "Has used AWS in a project", and an
// instruction to applicants, such as "Provide GitHub profile", is never asked. This rewords the facts saved the
// old way with the rules of lib/learning/gaps.ts as they were when it was written, and retires the ones that were
// instructions. Each old fact is kept as history, and its new wording points back at it, as an edit does. The
// new wording keeps the old one's embedding: a migration cannot run the embedding model, and the meaning is the
// same. What cited an old fact is marked stale, as after any edit. The answers themselves are kept.
export const questionFacts: Migration = {
  id: "0021-question-facts",
  sql: String.raw`
create function pg_temp.question_fact(requirement text) returns text language plpgsql as $$
declare
  t text := regexp_replace(regexp_replace(btrim(requirement), '\s+', ' ', 'g'), '[.?!]+$', '');
  m text[];
begin
  if t ~* '\yportfolio\y' then return null; end if;
  if t ~* '\y(github|gitlab|bitbucket|git hosting|linkedin|website)\y'
     and t ~* '^(please\s+)?(provide|share|include|submit|send|attach|add|links?|upload)\y|\y(profile|url|link)s?\y'
    then return null; end if;
  if (t ~* '^(please\s+)?(provide|submit|send|include|attach|upload|apply|complete|fill)\y'
      and t ~* '\y(resume|cv|cover letter|references?|transcripts?|samples?|salary|application|form|availability|notice period)\y')
     or t ~* '^(a\s+)?(resume|cv|cover letter|references)$'
    then return null; end if;

  m := regexp_match(t, '^(\d+\+?)\s*(?:\+\s*)?years?(?:\s+of)?(?:\s+(?:professional|hands-on|relevant|commercial|industry))?(?:\s+experience)?(?:\s+(with|in|using|of))?(?:\s+(.+))?$', 'i');
  if m is not null then
    if m[3] is null then return 'Has ' || m[1] || ' years of experience'; end if;
    return 'Has ' || m[1] || ' years of experience '
      || case when lower(m[2]) = 'in' then 'in' else 'with' end || ' ' || m[3];
  end if;

  m := regexp_match(t, '^(project|production) experience (?:using|with|in) (.+)$', 'i');
  if m is not null then
    return 'Has used ' || m[2] || case when lower(m[1]) = 'project' then ' in a project' else ' in production' end;
  end if;

  m := regexp_match(t, '^(?:(?:proven|solid|strong|hands-on|professional|demonstrated)\s+)?experience\s+(with|using|in)\s+(.+)$', 'i');
  if m is not null then
    if lower(m[1]) = 'using' then return 'Has used ' || m[2]; end if;
    return 'Has worked ' || lower(m[1]) || ' ' || m[2];
  end if;
  m := regexp_match(t, '^experience\s+(.+)$', 'i');
  if m is not null then return 'Has experience ' || m[1]; end if;

  m := regexp_match(t, '^(?:the\s+)?(?:ability|able) to (.+)$', 'i');
  if m is not null then return 'Can ' || m[1]; end if;

  if t ~* '^(knowledge|understanding|familiarity|proficiency|fluency|expertise)\y'
    then return 'Has ' || lower(left(t, 1)) || substr(t, 2); end if;
  if t ~* '^(bachelor|master|degree|phd|diploma)' then return 'Has a ' || t; end if;
  if t ~ '^(?:[A-Za-z]+ly\s+)?[A-Za-z]{2,}ing(?:\s+[a-z]|,|$)'
    then return 'Has experience ' || lower(left(t, 1)) || substr(t, 2); end if;

  return 'Has worked with ' || t;
end
$$;

create temporary table old_question_facts on commit drop as
select c.id, c.document_id, c.collection, c.embedding,
       pg_temp.question_fact(substring(c.text from '^Has (.*), as the user confirmed when asked\.$')) as fact
from chunks c join documents d on d.id = c.document_id
where d.origin = 'question' and c.retired_at is null
  and c.text ~ '^Has .*, as the user confirmed when asked\.$';

update chunks set retired_at = now() where id in (select id from old_question_facts);

insert into chunks (document_id, collection, text, embedding, replaces)
select document_id, collection, fact, embedding, id from old_question_facts where fact is not null;

update jobs set review_stale = true
where review is not null
  and exists (select 1 from jsonb_array_elements(review->'requirements') one,
                            jsonb_array_elements(one->'evidence') cited
              where (cited->>'factId')::uuid in (select id from old_question_facts));

update applications set stale = true
where exists (select 1 from old_question_facts old
              where jsonb_path_exists(jsonb_build_array(resume, cv, cover_letter), '$.**.factId ? (@ == $id)',
                                      jsonb_build_object('id', old.id::text)));

drop function pg_temp.question_fact(text);
`,
}
