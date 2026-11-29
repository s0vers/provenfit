delete from model_calls where task_id in (select id from tasks where thread_id = '90909090-9090-4090-8090-909090909090');
delete from threads where id = '90909090-9090-4090-8090-909090909090';

insert into threads (id, kind, title, updated_at)
values ('90909090-9090-4090-8090-909090909090', 'general', 'A long chat', '2026-11-20T12:00:00Z');

create temporary table long_chat_cards (n int primary key, name text not null, input jsonb not null, result jsonb not null);
insert into long_chat_cards values
  (0, 'import_document', '{"name":"resume.pdf"}', '{"kind":"import_document","name":"resume.pdf","collection":"resume","facts":[],"entries":[{"organisation":"","place":"","starts":"","ends":"","link":"","kind":"summary","title":"Summary","facts":["Senior frontend engineer with six years of React and TypeScript."]},{"organisation":"","place":"","starts":"","ends":"","link":"","kind":"skills","title":"Frontend","facts":["Frontend: React, TypeScript, GraphQL, CSS, Storybook"]},{"organisation":"Ledgerly","place":"Lisbon, Portugal","starts":"2021","ends":"2024","link":"","kind":"role","title":"Senior Frontend Engineer","facts":["Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","Mentored three mid-level engineers at Ledgerly, two of whom were promoted."]},{"organisation":"TypeScript, React","place":"","starts":"","ends":"Open Source","link":"https://github.com/jordanrivera/ledger-ui","kind":"project","title":"ledger-ui","facts":["Built ledger-ui, accessible form controls tested with Playwright."]}],"added":6,"duplicate":false,"leftOut":[{"text":"Ran Kubernetes clusters at Ledgerly for 9 years.","missing":["Kubernetes","9"]}],"known":[{"id":"66666666-6666-4666-8666-666666666601","text":"Served as Senior Frontend Engineer at Ledgerly from 2020, leading the design system for six teams.","source":"Portfolio website jordanrivera.dev"}],"gone":[],"disagrees":["Portfolio website jordanrivera.dev says Senior Frontend Engineer began 2020; this resume says 2021."],"links":["linkedin.com/in/jordanrivera"]}'),
  (1, 'build_resume', '{"jobId":"22222222-2222-4222-8222-222222222201","again":false}', '{"kind":"build_resume","jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","document":{"sections":[{"heading":"Summary","kind":"summary","lines":[{"text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","evidence":[{"factId":"55555555-5555-4555-8555-555555555501","text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentors engineers and takes products from design through release.","evidence":[{"factId":"55555555-5555-4555-8555-555555555502","text":"Mentors engineers and takes products from design through release.","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Technical Skills","kind":"skills","lines":[{"text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","evidence":[{"factId":"55555555-5555-4555-8555-555555555503","text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Testing: Playwright, Jest, Vitest","evidence":[{"factId":"55555555-5555-4555-8555-555555555504","text":"Testing: Playwright, Jest, Vitest","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Experience","kind":"roles","lines":[],"entries":[{"organisation":"Ledgerly","place":"Lisbon, Portugal","starts":"2021","ends":"2024","link":"","title":"Senior Frontend Engineer","lines":[{"text":"Led the design system used by six product teams, built in React and TypeScript.","evidence":[{"factId":"55555555-5555-4555-8555-555555555506","text":"Led the design system used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Built GraphQL data layers for the invoicing and payouts products.","evidence":[{"factId":"55555555-5555-4555-8555-555555555507","text":"Built GraphQL data layers for the invoicing and payouts products.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentored three mid-level engineers, two of whom were promoted.","evidence":[{"factId":"55555555-5555-4555-8555-555555555508","text":"Mentored three mid-level engineers, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]}]}]},{"heading":"Education","kind":"education","lines":[],"entries":[{"organisation":"BSc Computer Science","place":"Davis, California","starts":"2014","ends":"2018","link":"","title":"University of California, Davis","lines":[]}]}]},"removed":[{"text":"Applied AWS and Firebase in project work at Ledgerly.","reason":"It rests on a fact with no role, not Senior Frontend Engineer at Ledgerly."}]}'),
  (2, 'find_jobs', '{"search":"Frontend"}', '{"kind":"find_jobs","search":"Frontend","titles":["Frontend Engineer","React Developer"],"found":14,"fresh":3,"failed":[{"source":"jobicy","reason":"The board did not answer."}]}'),
  (3, 'propose_search', '{"about":"frontend roles"}', '{"kind":"propose_search","search":"Frontend roles","titles":["Frontend Engineer","React Developer","Design Systems Engineer"],"country":""}'),
  (4, 'pick_jobs', '{"search":"Frontend"}', '{"kind":"pick_jobs","search":"Frontend","ranked":true,"matches":[{"jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","location":"Remote, EU","url":"https://example.com/jobs/1","source":"remotive","rank":0.91,"note":null,"proof":["proven","proven","proven","open","missing"]},{"jobId":"22222222-2222-4222-8222-222222222202","title":"Design Systems Engineer","company":"Lumen Ledger","location":"Remote, EU","url":"https://example.com/jobs/2","source":"remotive","rank":0.84,"note":null,"proof":null},{"jobId":"22222222-2222-4222-8222-222222222203","title":"React Developer","company":"Ottervale","location":"Remote, EU","url":"https://example.com/jobs/3","source":"remotive","rank":0.62,"note":"Ranked lower: mentions on-call","proof":null}]}'),
  (5, 'review_job', '{"jobId":"22222222-2222-4222-8222-222222222201","again":false}', '{"kind":"review_job","jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","location":"Remote, EU","url":"https://example.com/jobs/1","summary":"Strong on design systems and mentoring; Kubernetes is not shown.","requirements":[{"text":"Design system ownership","must":true,"status":"proven","reason":"Led one for six teams.","evidence":[{"factId":"44444444-4444-4444-8444-444444444401","text":"Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"GraphQL","must":true,"status":"proven","reason":"Built GraphQL data layers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444402","text":"Built GraphQL data layers for the invoicing and payouts products at Ledgerly.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentoring engineers","must":true,"status":"proven","reason":"Mentored three engineers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444403","text":"Mentored three mid-level engineers at Ledgerly, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Kubernetes","must":false,"status":"open","reason":"No fact mentions it.","evidence":[]},{"text":"Native mobile experience","must":false,"status":"missing","reason":"The facts show web work only.","evidence":[]}]}');

create temporary table long_chat_slots (kind int, slot int, part text);
insert into long_chat_slots values
  (0, 0, 'user'), (0, 1, 'text'),
  (1, 0, 'user'), (1, 1, 'retrieve'), (1, 2, 'text'),
  (2, 0, 'user'), (2, 1, 'fetch'), (2, 2, 'ranked'), (2, 3, 'text'),
  (3, 0, 'user'), (3, 1, 'card'), (3, 2, 'text');

create temporary table long_chat_messages as
select turn, slot, part, '2026-11-01T08:00:00Z'::timestamptz + make_interval(secs => turn * 60 + slot * 5) as at
from generate_series(0, 666) as turn
join long_chat_slots on long_chat_slots.kind = case turn when 666 then 3 else turn % 4 end;

insert into messages (thread_id, role, text, result, tool, created_at)
select '90909090-9090-4090-8090-909090909090',
       case part when 'user' then 'user' else 'agent' end,
       case part
         when 'user' then format('Turn %s: what about the frontend roles at Quillstack and Lumen Ledger this week?', turn)
         when 'text' then format(E'Here is where turn %s stands. **Quillstack** still proves three of five requirements:\n\n- Design system ownership is proven by your Ledgerly work.\n- GraphQL is proven by the invoicing data layers.\n- Kubernetes is open, so tell me if you have used it.\n- Native mobile is missing.\n\nLumen Ledger ranks a little lower, at 0.84, mostly because its posting asks for Storybook and Figma together. Want a resume or a cover letter for either?', turn)
         else ''
       end,
       case part
         when 'ranked' then (select result from long_chat_cards where n = 4 + (turn / 4) % 2)
         when 'card' then (select result from long_chat_cards where n = (turn / 4) % 4)
       end,
       case part
         when 'retrieve' then jsonb_build_object('name', 'retrieve', 'input', jsonb_build_object('question', format('frontend experience, turn %s', turn)),
           'output', jsonb_build_object('facts', jsonb_build_array(
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444401', 'text', 'Led the design system at Ledgerly used by six product teams, built in React and TypeScript.'),
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444402', 'text', 'Built GraphQL data layers for the invoicing and payouts products at Ledgerly.'),
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444403', 'text', 'Mentored three mid-level engineers at Ledgerly, two of whom were promoted.'),
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444404', 'text', 'Cut the main bundle size by 38% at Ledgerly by splitting routes.'),
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444405', 'text', 'Wrote end-to-end tests in Playwright and unit tests in Jest.'),
             jsonb_build_object('id', '44444444-4444-4444-8444-444444444406', 'text', 'Deployed Node.js services with Docker and GitHub Actions.'))))
         when 'fetch' then jsonb_build_object('name', 'fetch_page', 'input', jsonb_build_object('url', format('https://example.com/jobs/%s', turn)),
           'output', left(repeat('Quillstack builds invoicing tools for small firms. The frontend team owns the design system and ships React and TypeScript to six product teams. ', 15), 2000) || '… (14210 more characters)')
         when 'ranked' then (select jsonb_build_object('name', name, 'input', input) from long_chat_cards where n = 4 + (turn / 4) % 2)
         when 'card' then (select jsonb_build_object('name', name, 'input', input) from long_chat_cards where n = (turn / 4) % 4)
       end,
       at
from long_chat_messages;

with turns as (
  select turn, min(at) as started, max(at) + interval '20 seconds' as finished
  from long_chat_messages group by turn
), made as (
  insert into tasks (kind, thread_id, state, created_at, started_at, finished_at)
  select 'reply', '90909090-9090-4090-8090-909090909090', 'done', started, started, finished from turns
  returning id
)
insert into model_calls (name, tier, model, task_id, unattended, input_tokens, output_tokens, cache_read_tokens, cost_usd)
select 'reply', 'mid', 'claude-sonnet-5-5', made.id, false, 6200, 410, 4100, 0.0281
from made, generate_series(1, 2);

drop table long_chat_messages, long_chat_slots, long_chat_cards;
