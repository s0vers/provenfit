insert into settings (key, value) values
  ('provider', '"openai-compatible"'), ('baseUrl', '"http://127.0.0.1:9/v1"'),
  ('models', '{"smart":"none","mid":"none","fast":"none"}'),
  ('dailyBudgetUsd', '2'), ('timeZone', '"Asia/Dhaka"'),
  ('contact', '{"links":["github.com/jordanrivera","https://www.jordanrivera.dev/"]}');

with doc as (
  insert into documents (collection, origin, name, content_hash) values ('resume', 'upload', 'resume.pdf', 'demo-seed') returning id
)
insert into chunks (id, document_id, collection, text, embedding)
select coalesce(fact.id, gen_random_uuid()), doc.id, 'resume', fact.text,
       ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector
from doc, (values
  ('44444444-4444-4444-8444-444444444401'::uuid, 'Led the design system at Ledgerly used by six product teams, built in React and TypeScript.'),
  ('44444444-4444-4444-8444-444444444402', 'Built GraphQL data layers for the invoicing and payouts products at Ledgerly.'),
  ('44444444-4444-4444-8444-444444444403', 'Mentored three mid-level engineers at Ledgerly, two of whom were promoted.'),
  (null, 'Cut the main bundle size by 38% at Ledgerly by splitting routes.'),
  (null, 'Senior Frontend Engineer at Ledgerly from 2021 to 2024.'),
  (null, 'Frontend Developer at Brightpath from 2018 to 2021, building Vue apps styled with Sass and bundled with Webpack.'),
  (null, 'Wrote end-to-end tests in Playwright and unit tests in Jest.'),
  (null, 'Moved the test suite from Cypress to Vitest.'),
  ('44444444-4444-4444-8444-444444444404', 'Deployed Node.js services with Docker and GitHub Actions.'),
  (null, 'Stored invoices in PostgreSQL and cached them in Redis.'),
  (null, 'Designed screens in Figma with the product designers.'),
  (null, 'Wrote data scripts in Python for the finance team.'),
  (null, 'Built charts with D3 for the payouts dashboard.'),
  (null, '8 years of experience building web products.'),
  (null, 'Is fluent in Spanish.')
) as fact(id, text);

with doc as (
  insert into documents (collection, origin, name, content_hash) values ('github', 'github', 'jordanrivera/ledger-ui', 'demo-seed-repo') returning id
)
insert into chunks (document_id, collection, text, embedding)
select doc.id, 'github', fact, ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector
from doc, unnest(array[
  'ledger-ui is a component library in TypeScript and React, documented in Storybook.',
  'ledger-ui has accessible form controls tested with Playwright.'
]) as fact;

insert into entries (id, kind, position, title, organisation, starts, ends, link, document_id)
select '77777777-7777-4777-8777-777777777701'::uuid, 'role', 0, 'Senior Frontend Engineer', 'Ledgerly', '2021',
       '2024', '', id
from documents where content_hash = 'demo-seed'
union all
select '77777777-7777-4777-8777-777777777702', 'project', 1, 'ledger-ui', '', '', '',
       'https://github.com/jordanrivera/ledger-ui', id
from documents where content_hash = 'demo-seed-repo';
update chunks set entry_id = '77777777-7777-4777-8777-777777777701'
where collection = 'resume' and text like '%at Ledgerly%';
update chunks set entry_id = '77777777-7777-4777-8777-777777777702' where collection = 'github';

insert into map_names (key, hidden) values ('tool:sass', true), ('tool:webpack', true);

insert into searches (id, name, criteria) values
  ('11111111-1111-4111-8111-111111111111', 'Frontend', '{"titles":["Frontend Engineer","React Developer"],"sources":["remotive","himalayas","companies"]}');

insert into jobs (id, source, external_id, url, title, company, location, posting, embedding)
select id::uuid, 'remotive', id, 'https://example.com/jobs/' || n, title, company, 'Remote, EU',
       jsonb_build_object('description', 'Own our design system.'),
       ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector
from (values
  ('22222222-2222-4222-8222-222222222201', 1, 'Senior Frontend Engineer', 'Quillstack'),
  ('22222222-2222-4222-8222-222222222202', 2, 'Design Systems Engineer', 'Lumen Ledger'),
  ('22222222-2222-4222-8222-222222222203', 3, 'React Developer', 'Ottervale'),
  ('22222222-2222-4222-8222-222222222204', 4, 'Frontend Engineer, Payments', 'Northwind Atlas')
) as job(id, n, title, company);

insert into jobs (id, source, external_id, url, title, company, location, posting, embedding, first_seen_at, posted_at, closed_at)
select id::uuid, 'remotive', id, 'https://example.com/jobs/' || n, title, company, 'Remote, EU',
       jsonb_build_object('description', 'Keep the platform running.'),
       ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector,
       now() - interval '40 days', now() - interval '40 days', closed
from (values
  ('22222222-2222-4222-8222-222222222205', 5, 'Platform Engineer', 'Ironbark', null::timestamptz),
  ('22222222-2222-4222-8222-222222222206', 6, 'Staff Frontend Engineer', 'Kestrel', now())
) as job(id, n, title, company, closed);

insert into jobs (id, source, external_id, url, title, company, location, posting, embedding, first_seen_at, posted_at)
values ('22222222-2222-4222-8222-222222222207', 'remotive', '22222222-2222-4222-8222-222222222207',
        'https://example.com/jobs/7', 'Backend Engineer', 'Tidewater', 'Remote, EU', '{}', null,
        now() - interval '200 days', now() - interval '200 days');

update jobs set first_seen_at = now() - interval '2 hours'
where id in ('22222222-2222-4222-8222-222222222202', '22222222-2222-4222-8222-222222222204');

insert into jobs (id, source, external_id, url, title, company, location, posting, embedding, first_seen_at)
values ('22222222-2222-4222-8222-222222222221', 'arbeitnow', 'quillstack-1', 'https://example.com/arbeitnow/1',
        'Senior Frontend Engineer', 'Quillstack', 'Remote, EU',
        jsonb_build_object('description', 'Own our design system.'),
        ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector,
        now() + interval '1 minute');
update jobs set group_key = concat_ws(E'\n', 'quillstack', 'senior frontend engineer', 'eu', '1')
where id in ('22222222-2222-4222-8222-222222222201', '22222222-2222-4222-8222-222222222221');

insert into settings (key, value)
values ('jobsSeenAt', to_jsonb(to_char((now() - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));

update jobs set rank = seeded.rank, review = seeded.review::jsonb, reviewed_at = seeded.reviewed_at, note = seeded.note
from (values
  ('22222222-2222-4222-8222-222222222201'::uuid, 0.91,
   '{"summary":"Strong on design systems and mentoring; Kubernetes is not shown.","requirements":[
     {"text":"Design system ownership","must":true,"status":"proven","reason":"Led one for six teams.","evidence":[{"factId":"44444444-4444-4444-8444-444444444401","text":"Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"GraphQL","must":true,"status":"proven","reason":"Built GraphQL data layers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444402","text":"Built GraphQL data layers for the invoicing and payouts products at Ledgerly.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"Mentoring engineers","must":true,"status":"proven","reason":"Mentored three engineers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444403","text":"Mentored three mid-level engineers at Ledgerly, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"Kubernetes","must":false,"status":"open","reason":"No fact mentions it.","evidence":[]},
     {"text":"Native mobile experience","must":false,"status":"missing","reason":"The facts show web work only.","evidence":[]}]}', now(), null),
  ('22222222-2222-4222-8222-222222222202', 0.84, null, null::timestamptz, null),
  ('22222222-2222-4222-8222-222222222203', 0.62, null, null::timestamptz, 'Ranked lower: mentions on-call'),
  ('22222222-2222-4222-8222-222222222205', 0.4,
   '{"summary":"Deploys services; on-call is not shown.","requirements":[
     {"text":"Container deployments","must":true,"status":"proven","reason":"Deployed with Docker.","evidence":[{"factId":"44444444-4444-4444-8444-444444444404","text":"Deployed Node.js services with Docker and GitHub Actions.","source":{"name":"resume.pdf","origin":"upload"}}]}]}', now(), null),
  ('22222222-2222-4222-8222-222222222204', 0.58, null, null::timestamptz, null)
) as seeded(id, rank, review, reviewed_at, note)
where jobs.id = seeded.id;

insert into jobs (id, source, external_id, url, title, company, location, posting, embedding, can_apply, apply_reason)
values ('22222222-2222-4222-8222-222222222208', 'jobicy', '22222222-2222-4222-8222-222222222208',
        'https://example.com/jobs/8', 'Data Engineer', 'Prairie Freight', 'United States',
        jsonb_build_object('description', 'Own our design system.', 'remote', true),
        ('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector,
        'cannot', 'Remote, United States only');
update jobs set can_apply = 'unclear' where id = '22222222-2222-4222-8222-222222222202';
insert into settings (key, value) values ('workPlace',
  '{"city":"Dhaka","country":"Bangladesh","remoteAnywhere":true,"remoteRegions":["Asia","APAC"],"onsiteHome":true,"abroadWithSponsorship":true}');

insert into matches (search_id, job_id)
select '11111111-1111-4111-8111-111111111111', id from jobs;

insert into applications (job_id, stage) values ('22222222-2222-4222-8222-222222222201', 'applied');

insert into learnings (statement, state, direction, terms) values
  ('Avoid on-call roles', 'proposed', 'avoid', '{on-call,pager}'),
  ('Prefer design system work', 'approved', 'prefer', '{"design system"}');
insert into learnings (statement, state, direction, terms, kind, fact_ids, support) values
  ('Offer "Built GraphQL data layers for the invoicing and payouts products at Ledgerly." when a message mentions "payouts"',
   'approved', 'prefer', '{payouts}', 'retrieval', '{44444444-4444-4444-8444-444444444402}', 2);
insert into spelling_suggestions (node_key, phrase, support) values
  ('tool:graphql', 'data layers', 3), ('tool:graphql', 'query language', 3);
insert into questions (requirement, asked_by) values ('Kubernetes', 3), ('Terraform', 2),
  ('Experience with Kafka', 2), ('Experience with Rust', 2), ('Ability to work across time zones', 12),
  ('Experience with Elixir', 1), ('Link to your LinkedIn profile', 5), ('Provide GitHub profile', 9),
  ('Submit a cover letter', 9);

insert into threads (id, kind, title)
values ('33333333-3333-4333-8333-333333333301', 'general', 'Finding frontend jobs');

with thread as (select id from threads where id = '33333333-3333-4333-8333-333333333301')
insert into messages (thread_id, role, text, result, created_at)
select thread.id, role, body, result::jsonb, now() + (n || ' seconds')::interval
from thread, (values
  (1, 'user', 'Uploaded resume.pdf', null),
  (2, 'agent', '', '{"kind":"import_document","name":"resume.pdf","collection":"resume","facts":["Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","Cut the main bundle size by 38% at Ledgerly by splitting routes.","Mentored three mid-level engineers at Ledgerly, two of whom were promoted."],"added":4,"duplicate":false,"leftOut":[{"text":"Ran Kubernetes clusters at Ledgerly for 9 years.","missing":["Kubernetes","9"]}],"links":["linkedin.com/in/jordanrivera"]}'),
  (3, 'user', 'Find frontend jobs and review the best one', null),
  (4, 'agent', '', '{"kind":"pick_jobs","search":"Frontend","ranked":true,"matches":[
     {"jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","location":"Remote, EU","url":"https://example.com/jobs/1","source":"remotive","rank":0.91,"note":null,"proof":["proven","proven","proven","open","missing"]},
     {"jobId":"22222222-2222-4222-8222-222222222202","title":"Design Systems Engineer","company":"Lumen Ledger","location":"Remote, EU","url":"https://example.com/jobs/2","source":"remotive","rank":0.84,"note":null,"proof":null},
     {"jobId":"22222222-2222-4222-8222-222222222203","title":"React Developer","company":"Ottervale","location":"Remote, EU","url":"https://example.com/jobs/3","source":"remotive","rank":0.62,"note":"Ranked lower: mentions on-call","proof":null}]}'),
  (5, 'agent', '', '{"kind":"review_job","jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","location":"Remote, EU","url":"https://example.com/jobs/1","summary":"Strong on design systems and mentoring; Kubernetes is not shown.","requirements":[
     {"text":"Design system ownership","must":true,"status":"proven","reason":"Led one for six teams.","evidence":[{"factId":"44444444-4444-4444-8444-444444444401","text":"Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"GraphQL","must":true,"status":"proven","reason":"Built GraphQL data layers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444402","text":"Built GraphQL data layers for the invoicing and payouts products at Ledgerly.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"Mentoring engineers","must":true,"status":"proven","reason":"Mentored three engineers.","evidence":[{"factId":"44444444-4444-4444-8444-444444444403","text":"Mentored three mid-level engineers at Ledgerly, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]},
     {"text":"Kubernetes","must":false,"status":"open","reason":"No fact mentions it.","evidence":[]},
     {"text":"Native mobile experience","must":false,"status":"missing","reason":"The facts show web work only.","evidence":[]}]}'),
  (6, 'agent', 'I found three postings and reviewed the best one. **Quillstack** proves three of five requirements:

- Kubernetes is open, so tell me if you have used it.
- Native mobile is missing.

Want a resume for it?', null)
) as message(n, role, body, result);

update messages set file = '{"name":"resume.pdf","type":"application/pdf"}' where text = 'Uploaded resume.pdf';
update messages set reasoning = 'The best match is Quillstack. Three requirements are proven; Kubernetes is open.'
where text like 'I found three postings%';
insert into messages (thread_id, role, text, tool, created_at)
select id, 'agent', '',
       '{"name":"retrieve","input":{"question":"frontend experience"},"output":{"facts":[{"text":"Led the design system at Ledgerly used by six product teams."}]}}'::jsonb,
       now() + interval '3500 milliseconds'
from threads where id = '33333333-3333-4333-8333-333333333301';

insert into messages (thread_id, role, text, result, created_at)
select id, 'agent', '',
       '{"kind":"propose_search","search":"Frontend roles","titles":["Frontend Engineer","React Developer"],"country":""}'::jsonb,
       now() + interval '2500 milliseconds'
from threads where id = '33333333-3333-4333-8333-333333333301';

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333302', 'report', 'Morning report, 13 Nov', now() - interval '1 day');
insert into messages (thread_id, role, text, result, created_at)
values ('33333333-3333-4333-8333-333333333302', 'agent', '',
        '{"kind":"daily_search","searches":[{"name":"Frontend","found":4,"fresh":2,"reviewed":[
           {"jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","proof":["proven","proven","proven","open","missing"]},
           {"title":"Design Systems Engineer","company":"Lumen Ledger","proof":["proven","open"]}]}],
          "stopped":null}'::jsonb,
        now() - interval '1 day');

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333303', 'general', 'Writing for Quillstack', now() - interval '2 hours');
insert into messages (thread_id, role, text, tool, created_at)
select '33333333-3333-4333-8333-333333333303', role, body, tool::jsonb, now() - interval '2 hours' + (n || ' seconds')::interval
from (values
  (1, 'user', 'Write a resume and a cover letter for the Quillstack job', null),
  (2, 'agent', '', '{"name":"build_resume","input":{"jobId":"22222222-2222-4222-8222-222222222201","again":false},"held":{"usd":0.039,"about":"Senior Frontend Engineer at Quillstack","state":"waiting"}}'),
  (3, 'agent', '', '{"name":"write_cover_letter","input":{"jobId":"22222222-2222-4222-8222-222222222201","again":false},"held":{"usd":0.028,"about":"Senior Frontend Engineer at Quillstack","state":"waiting"}}'),
  (4, 'agent', 'I will write both once you say go.', null)
) as message(n, role, body, tool);

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333304', 'general', 'Reading Quillstack''s page', now() - interval '3 hours');
insert into messages (thread_id, role, text, tool, created_at)
select '33333333-3333-4333-8333-333333333304', role, body, tool::jsonb, now() - interval '3 hours' + (n || ' seconds')::interval
from (values
  (1, 'user', 'What does Quillstack do?', null),
  (2, 'agent', '', '{"name":"fetch_page","input":{"url":"https://example.com/quillstack"},"output":"Quillstack builds invoicing tools for small firms."}')
) as message(n, role, body, tool);
insert into tasks (kind, thread_id, state, started_at, finished_at)
values ('reply', '33333333-3333-4333-8333-333333333304', 'cancelled', now() - interval '3 hours',
        now() - interval '3 hours' + interval '1 minute');

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333305', 'general', 'Searching while busy', now() - interval '4 hours');
insert into messages (thread_id, role, text, created_at)
values ('33333333-3333-4333-8333-333333333305', 'user', 'Find me frontend jobs in Berlin', now() - interval '4 hours');
insert into tasks (kind, thread_id, state, error, started_at, finished_at)
values ('reply', '33333333-3333-4333-8333-333333333305', 'failed',
        'The provider is turning requests down for now because too many are being made. Wait a minute and try again.',
        now() - interval '4 hours', now() - interval '4 hours' + interval '10 seconds');

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333306', 'general', 'Checking for Lumen Ledger', now() - interval '5 hours');
insert into messages (thread_id, role, text, tool, created_at)
select '33333333-3333-4333-8333-333333333306', role, body, tool::jsonb, now() - interval '5 hours' + (n || ' seconds')::interval
from (values
  (1, 'user', 'Run the ATS check on my resume for "Design Systems Engineer" at Lumen Ledger.', null),
  (2, 'agent', '', '{"name":"build_resume","input":{"jobId":"22222222-2222-4222-8222-222222222202","again":false},"held":{"usd":0.039,"about":"Design Systems Engineer at Lumen Ledger","state":"waiting"}}'),
  (3, 'agent', '', '{"name":"ats_check","input":{"jobId":"22222222-2222-4222-8222-222222222202","document":"resume"},"held":{"usd":0.0003,"about":"Design Systems Engineer at Lumen Ledger","state":"waiting"}}')
) as message(n, role, body, tool);

insert into threads (id, kind, title, updated_at)
values ('33333333-3333-4333-8333-333333333307', 'general', 'Resume for Quillstack', now() - interval '6 hours');
insert into messages (thread_id, role, text, result, created_at)
select '33333333-3333-4333-8333-333333333307', role, body, result::jsonb, now() - interval '6 hours' + (n || ' seconds')::interval
from (values
  (1, 'user', 'Uploaded resume.pdf', null),
  (2, 'agent', '', '{"kind":"import_document","name":"resume.pdf","collection":"resume","facts":[],"entries":[{"organisation":"","place":"","starts":"","ends":"","link":"","kind":"summary","title":"Summary","facts":["Senior frontend engineer with six years of React and TypeScript."]},{"organisation":"","place":"","starts":"","ends":"","link":"","kind":"skills","title":"Frontend","facts":["Frontend: React, TypeScript, GraphQL, CSS, Storybook"]},{"organisation":"Ledgerly","place":"Lisbon, Portugal","starts":"2021","ends":"2024","link":"","kind":"role","title":"Senior Frontend Engineer","facts":["Led the design system at Ledgerly used by six product teams, built in React and TypeScript.","Mentored three mid-level engineers at Ledgerly, two of whom were promoted."]},{"organisation":"TypeScript, React","place":"","starts":"","ends":"Open Source","link":"https://github.com/jordanrivera/ledger-ui","kind":"project","title":"ledger-ui","facts":["Built ledger-ui, accessible form controls tested with Playwright."]}],"added":6,"duplicate":false,"leftOut":[],"known":[{"id":"66666666-6666-4666-8666-666666666601","text":"Served as Senior Frontend Engineer at Ledgerly from 2020, leading the design system for six teams.","source":"Portfolio website jordanrivera.dev"},{"id":"66666666-6666-4666-8666-666666666602","text":"Skills in React, TypeScript, GraphQL, CSS and Storybook.","source":"resume.pdf"}],"gone":[],"disagrees":["Portfolio website jordanrivera.dev says Senior Frontend Engineer began 2020; this resume says 2021."],"links":[]}'),
  (3, 'user', 'Write a resume for the Quillstack job', null),
  (4, 'agent', '', '{"kind":"build_resume","jobId":"22222222-2222-4222-8222-222222222201","title":"Senior Frontend Engineer","company":"Quillstack","document":{"sections":[{"heading":"Summary","kind":"summary","lines":[{"text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","evidence":[{"factId":"55555555-5555-4555-8555-555555555501","text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentors engineers and takes products from design through release.","evidence":[{"factId":"55555555-5555-4555-8555-555555555502","text":"Mentors engineers and takes products from design through release.","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Technical Skills","kind":"skills","lines":[{"text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","evidence":[{"factId":"55555555-5555-4555-8555-555555555503","text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Testing: Playwright, Jest, Vitest","evidence":[{"factId":"55555555-5555-4555-8555-555555555504","text":"Testing: Playwright, Jest, Vitest","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Delivery: Docker, GitHub Actions, Figma","evidence":[{"factId":"55555555-5555-4555-8555-555555555505","text":"Delivery: Docker, GitHub Actions, Figma","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Experience","kind":"roles","lines":[],"entries":[{"organisation":"Ledgerly","place":"Lisbon, Portugal","starts":"2021","ends":"2024","link":"","title":"Senior Frontend Engineer","lines":[{"text":"Led the design system used by six product teams, built in React and TypeScript.","evidence":[{"factId":"55555555-5555-4555-8555-555555555506","text":"Led the design system used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Built GraphQL data layers for the invoicing and payouts products.","evidence":[{"factId":"55555555-5555-4555-8555-555555555507","text":"Built GraphQL data layers for the invoicing and payouts products.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentored three mid-level engineers, two of whom were promoted.","evidence":[{"factId":"55555555-5555-4555-8555-555555555508","text":"Mentored three mid-level engineers, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]}]},{"organisation":"Brightpath","place":"Porto, Portugal","starts":"2018","ends":"2021","link":"","title":"Frontend Developer","lines":[{"text":"Built Vue apps styled with Sass and bundled with Webpack.","evidence":[{"factId":"55555555-5555-4555-8555-555555555509","text":"Built Vue apps styled with Sass and bundled with Webpack.","source":{"name":"resume.pdf","origin":"upload"}}]}]}]},{"heading":"Projects","kind":"projects","lines":[],"entries":[{"organisation":"TypeScript, React, Storybook","place":"","starts":"","ends":"Open Source","link":"https://github.com/jordanrivera/ledger-ui","title":"ledger-ui","lines":[{"text":"Accessible form controls, tested with Playwright and documented in Storybook.","evidence":[{"factId":"55555555-5555-4555-8555-555555555510","text":"Accessible form controls, tested with Playwright and documented in Storybook.","source":{"name":"resume.pdf","origin":"upload"}}]}]}]},{"heading":"Education","kind":"education","lines":[],"entries":[{"organisation":"BSc Computer Science","place":"Davis, California","starts":"2014","ends":"2018","link":"","title":"University of California, Davis","lines":[]}]}]},"removed":[{"text":"Applied AWS and Firebase in project work at Ledgerly.","reason":"It rests on a fact with no role, not Senior Frontend Engineer at Ledgerly."}]}')
) as message(n, role, body, result);
update applications set resume = '{"sections":[{"heading":"Summary","kind":"summary","lines":[{"text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","evidence":[{"factId":"55555555-5555-4555-8555-555555555501","text":"Senior frontend engineer with six years of React and TypeScript, leading design systems used by many teams.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentors engineers and takes products from design through release.","evidence":[{"factId":"55555555-5555-4555-8555-555555555502","text":"Mentors engineers and takes products from design through release.","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Technical Skills","kind":"skills","lines":[{"text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","evidence":[{"factId":"55555555-5555-4555-8555-555555555503","text":"Frontend: React, TypeScript, GraphQL, CSS, Storybook","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Testing: Playwright, Jest, Vitest","evidence":[{"factId":"55555555-5555-4555-8555-555555555504","text":"Testing: Playwright, Jest, Vitest","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Delivery: Docker, GitHub Actions, Figma","evidence":[{"factId":"55555555-5555-4555-8555-555555555505","text":"Delivery: Docker, GitHub Actions, Figma","source":{"name":"resume.pdf","origin":"upload"}}]}],"entries":[]},{"heading":"Experience","kind":"roles","lines":[],"entries":[{"organisation":"Ledgerly","place":"Lisbon, Portugal","starts":"2021","ends":"2024","link":"","title":"Senior Frontend Engineer","lines":[{"text":"Led the design system used by six product teams, built in React and TypeScript.","evidence":[{"factId":"55555555-5555-4555-8555-555555555506","text":"Led the design system used by six product teams, built in React and TypeScript.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Built GraphQL data layers for the invoicing and payouts products.","evidence":[{"factId":"55555555-5555-4555-8555-555555555507","text":"Built GraphQL data layers for the invoicing and payouts products.","source":{"name":"resume.pdf","origin":"upload"}}]},{"text":"Mentored three mid-level engineers, two of whom were promoted.","evidence":[{"factId":"55555555-5555-4555-8555-555555555508","text":"Mentored three mid-level engineers, two of whom were promoted.","source":{"name":"resume.pdf","origin":"upload"}}]}]},{"organisation":"Brightpath","place":"Porto, Portugal","starts":"2018","ends":"2021","link":"","title":"Frontend Developer","lines":[{"text":"Built Vue apps styled with Sass and bundled with Webpack.","evidence":[{"factId":"55555555-5555-4555-8555-555555555509","text":"Built Vue apps styled with Sass and bundled with Webpack.","source":{"name":"resume.pdf","origin":"upload"}}]}]}]},{"heading":"Projects","kind":"projects","lines":[],"entries":[{"organisation":"TypeScript, React, Storybook","place":"","starts":"","ends":"Open Source","link":"https://github.com/jordanrivera/ledger-ui","title":"ledger-ui","lines":[{"text":"Accessible form controls, tested with Playwright and documented in Storybook.","evidence":[{"factId":"55555555-5555-4555-8555-555555555510","text":"Accessible form controls, tested with Playwright and documented in Storybook.","source":{"name":"resume.pdf","origin":"upload"}}]}]}]},{"heading":"Education","kind":"education","lines":[],"entries":[{"organisation":"BSc Computer Science","place":"Davis, California","starts":"2014","ends":"2018","link":"","title":"University of California, Davis","lines":[]}]}]}'
where job_id = '22222222-2222-4222-8222-222222222201';

insert into model_calls (name, tier, model, unattended, input_tokens, output_tokens, cache_read_tokens, cost_usd) values
  ('reply', 'mid', 'anthropic/claude-sonnet-4-5-20250929', false, 184230, 12840, 40210, 0.8123),
  ('review_job', 'smart', 'anthropic/claude-opus-4-1-20250805', true, 52310, 8120, 0, 0.4410),
  ('name_thread', 'fast', 'anthropic/claude-haiku-4-5-20251001', false, 3120, 240, 0, 0.0042);
