import type { Migration } from "../migrate"

export const shortKeys: Migration = {
  id: "0030-short-keys",
  sql: String.raw`
create function pg_temp.short_keys(t text, saved text[]) returns text language plpgsql as $$
declare
  k text;
begin
  if t is null then return t; end if;
  foreach k in array saved loop
    t := replace(t, k, left(k, 7) || '…' || right(k, 4));
  end loop;
  t := regexp_replace(t, '\m(sk-[[:alnum:]_-]{4})[[:alnum:]_-]{12,}([[:alnum:]_-]{4})(?![[:alnum:]_-])', '\1…\2', 'g');
  t := regexp_replace(t, '\m(AIza[[:alnum:]_-]{3})[[:alnum:]_-]{23,}([[:alnum:]_-]{4})(?![[:alnum:]_-])', '\1…\2', 'g');
  t := regexp_replace(t, '\m(gh[pousr]_[[:alnum:]]{3})[[:alnum:]]{23,}([[:alnum:]]{4})(?![[:alnum:]])', '\1…\2', 'g');
  t := regexp_replace(t, '\m(github_)pat_[[:alnum:]_]{26,}([[:alnum:]_]{4})(?![[:alnum:]_])', '\1…\2', 'g');
  return t;
end $$;

create temp table saved_keys on commit drop as
select coalesce(array_agg(value #>> '{}'), '{}') as keys from settings
where key in ('apiKey', 'githubToken', 'githubRefreshToken')
  and jsonb_typeof(value) = 'string' and length(value #>> '{}') >= 12;

update messages m set
  text = pg_temp.short_keys(m.text, s.keys),
  reasoning = pg_temp.short_keys(m.reasoning, s.keys),
  tool = pg_temp.short_keys(m.tool::text, s.keys)::jsonb,
  result = pg_temp.short_keys(m.result::text, s.keys)::jsonb
from saved_keys s
where m.text is distinct from pg_temp.short_keys(m.text, s.keys)
   or m.reasoning is distinct from pg_temp.short_keys(m.reasoning, s.keys)
   or m.tool::text is distinct from pg_temp.short_keys(m.tool::text, s.keys)
   or m.result::text is distinct from pg_temp.short_keys(m.result::text, s.keys);

update threads t set title = pg_temp.short_keys(t.title, s.keys)
from saved_keys s where t.title is distinct from pg_temp.short_keys(t.title, s.keys);

update chunks c set text = pg_temp.short_keys(c.text, s.keys)
from saved_keys s where c.text is distinct from pg_temp.short_keys(c.text, s.keys);

drop function pg_temp.short_keys(text, text[]);
`,
}
