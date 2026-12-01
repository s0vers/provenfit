import { Client, Pool } from "pg"
import { afterAll, beforeAll, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { migrate, migrateWhenReady } from "@/lib/db/migrate"
import { groupJobs } from "@/lib/jobs/group"
import { gapOf } from "@/lib/learning/gaps"

test("the schema has every table in ARCHITECTURE.md", async () => {
  const rows = await query<{ table_name: string }>(
    "select table_name from information_schema.tables where table_schema = 'public' order by 1",
  )
  expect(rows.map((row) => row.table_name)).toEqual([
    "applications",
    "board_postings",
    "boards",
    "chunks",
    "documents",
    "entries",
    "feedback",
    "jobs",
    "learnings",
    "map_build",
    "map_names",
    "map_node_facts",
    "map_nodes",
    "matches",
    "messages",
    "migrations",
    "model_calls",
    "questions",
    "retrieval_cases",
    "retrievals",
    "searches",
    "settings",
    "spelling_suggestions",
    "stage_changes",
    "tasks",
    "threads",
  ])
})

test("migrating twice applies each migration once", async () => {
  await migrate()
  const [{ count }] = await query<{ count: string }>("select count(*) from migrations")
  expect(count).toBe("36")
})

test("a task keeps no trace: its messages are the record of a turn", async () => {
  const columns = await query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'tasks'",
  )
  expect(columns.map((column) => column.column_name)).not.toContain("trace")
})

test("a task keeps no progress: the daily run's report is in its chat and a turn's steps are told as they happen", async () => {
  const columns = await query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'tasks'",
  )
  expect(columns.map((column) => column.column_name)).not.toContain("progress")
})

test("a search keeps no template: nothing reads one", async () => {
  const columns = await query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'searches'",
  )
  expect(columns.map((column) => column.column_name)).not.toContain("template")
})

test("a document must belong to a known collection", async () => {
  await expect(
    query(
      "insert into documents (collection, origin, name, content_hash) values ('unknown', 'upload', 'x', 'h')",
    ),
  ).rejects.toThrow(/documents_collection_check/)
})

const name = "provenfit_test_migrate"
let old: Pool

beforeAll(async () => {
  const admin = new URL(process.env.DATABASE_URL!)
  admin.pathname = "/postgres"
  const client = new Client({ connectionString: admin.href })
  await client.connect()
  await client.query(`drop database if exists ${name} with (force)`)
  await client.query(`create database ${name}`)
  await client.end()
  const target = new URL(process.env.DATABASE_URL!)
  target.pathname = `/${name}`
  old = new Pool({ connectionString: target.href })
}, 60_000)
afterAll(() => old?.end())

const vector = `('[' || array_to_string(array_fill(0.03::float8, array[768]), ',') || ']')::vector`
const reviewed = (summary: string) =>
  JSON.stringify({ summary, requirements: [{ text: "GraphQL", status: "proven" }] })

test("moving rank and review onto the job keeps each job's best rank and newest review", async () => {
  await migrate({ pool: old, until: "0011-several-chats" })
  await old.query(`
    insert into searches (id, name, criteria, template) values
      ('11111111-1111-4111-8111-111111111111', 'Frontend', '{"titles":["a"],"sources":[]}', 'classic'),
      ('11111111-1111-4111-8111-111111111112', 'React', '{"titles":["a"],"sources":[]}', 'classic');
    insert into jobs (id, source, external_id, url, title, company, posting, embedding, first_seen_at) values
      ('22222222-2222-4222-8222-222222222201', 'remotive', '1', 'u', 'Frontend', 'Quillstack',
       '{"postedAt":"2026-10-01T09:00:00.000Z"}', ${vector}, '2026-11-01'),
      ('22222222-2222-4222-8222-222222222202', 'remotive', '2', 'u', 'React', 'Lumen',
       '{"postedAt":"2027-01-01"}', ${vector}, '2026-11-02'),
      ('22222222-2222-4222-8222-222222222203', 'pasted', '3', 'u', 'Design', 'Ottervale',
       '{"postedAt":"last week"}', ${vector}, '2026-11-03');
    insert into matches (search_id, job_id, rank, note, review, reviewed_at, stale) values
      ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222201', 0.4, null,
       '${reviewed("older")}', '2026-11-01', false),
      ('11111111-1111-4111-8111-111111111112', '22222222-2222-4222-8222-222222222201', 0.9, 'moved',
       '${reviewed("newer")}', '2026-11-05', true),
      ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222202', 0.5, null,
       null, null, false);
  `)

  await migrate({ pool: old, until: "0012-job-rank-review" })

  const { rows } = await old.query(
    `select title, rank::float8 as rank, note, review->>'summary' as summary, review_stale,
            posted_at::date::text as posted
     from jobs order by title`,
  )
  expect(rows).toEqual([
    {
      title: "Design",
      rank: 0,
      note: null,
      summary: null,
      review_stale: false,
      posted: "2026-11-03",
    },
    {
      title: "Frontend",
      rank: expect.closeTo(0.9, 5),
      note: "moved",
      summary: "newer",
      review_stale: true,
      posted: "2026-10-01",
    },
    {
      title: "React",
      rank: 0.5,
      note: null,
      summary: null,
      review_stale: false,
      posted: "2026-11-02",
    },
  ])
  const columns = await old.query(
    "select column_name from information_schema.columns where table_name = 'matches' order by 1",
  )
  expect(columns.rows.map((row) => row.column_name)).toEqual([
    "created_at",
    "id",
    "job_id",
    "search_id",
  ])
})

test("a job's applications become one, keeping its latest stage and every document", async () => {
  await old.query(`
    insert into matches (search_id, job_id) values
      ('11111111-1111-4111-8111-111111111112', '22222222-2222-4222-8222-222222222202');
  `)
  await old.query(`
    insert into applications (match_id, stage, resume, cover_letter, claim_check, ats_result,
                              interview_prep, stale, updated_at)
    select m.id, 'written', '{"sections":[{"heading":"older resume","lines":[]}]}',
           '{"sections":[{"heading":"cover letter","lines":[]}]}',
           '{"resume":{"removed":[{"text":"older","reason":"r"}]},"cover_letter":{"removed":[]}}',
           '{"resume":{"found":1,"total":2,"keywords":[]}}', null, false, '2026-11-01'
    from matches m join searches s on s.id = m.search_id
    where s.name = 'Frontend' and m.job_id = '22222222-2222-4222-8222-222222222201';
    insert into applications (match_id, stage, resume, claim_check, interview_prep, stale, updated_at)
    select m.id, 'interview', '{"sections":[{"heading":"newer resume","lines":[]}]}',
           '{"resume":{"removed":[]}}', '{"questions":[]}', true, '2026-11-05'
    from matches m join searches s on s.id = m.search_id
    where s.name = 'React' and m.job_id = '22222222-2222-4222-8222-222222222201';
    insert into applications (match_id, stage)
    select m.id, 'applied' from matches m join searches s on s.id = m.search_id
    where s.name = 'React' and m.job_id = '22222222-2222-4222-8222-222222222202';
  `)

  await migrate({ pool: old, until: "0013-job-applications" })

  const { rows } = await old.query(
    `select j.title, a.stage, a.resume->'sections'->0->>'heading' as resume,
            a.cover_letter->'sections'->0->>'heading' as cover_letter, a.claim_check, a.ats_result,
            a.interview_prep is not null as prep, a.stale
     from applications a join jobs j on j.id = a.job_id order by j.title`,
  )
  expect(rows).toEqual([
    {
      title: "Frontend",
      stage: "interview",
      resume: "newer resume",
      cover_letter: "cover letter",
      claim_check: { resume: { removed: [] }, cover_letter: { removed: [] } },
      ats_result: null,
      prep: true,
      stale: true,
    },
    {
      title: "React",
      stage: "applied",
      resume: null,
      cover_letter: null,
      claim_check: null,
      ats_result: null,
      prep: false,
      stale: false,
    },
  ])
})

test("Not a fit moves onto the job: one verdict per job, the newest reason kept, its learning kept", async () => {
  await old.query(`
    insert into feedback (id, subject_kind, subject_id, verdict, reason, created_at)
    select '44444444-4444-4444-8444-444444444401', 'match', m.id, 'unfit', 'on-call', '2026-11-01'
    from matches m join searches s on s.id = m.search_id
    where s.name = 'Frontend' and m.job_id = '22222222-2222-4222-8222-222222222201';
    insert into feedback (id, subject_kind, subject_id, verdict, reason, created_at)
    select '44444444-4444-4444-8444-444444444402', 'match', m.id, 'unfit', null, '2026-11-05'
    from matches m join searches s on s.id = m.search_id
    where s.name = 'React' and m.job_id = '22222222-2222-4222-8222-222222222201';
    insert into feedback (subject_kind, subject_id, verdict) values
      ('match', '55555555-5555-4555-8555-555555555555', 'unfit');
    insert into learnings (feedback_id, statement, terms) values
      ('44444444-4444-4444-8444-444444444401', 'Avoid on-call roles', '{on-call}');
  `)

  await migrate({ pool: old, until: "0014-job-feedback" })

  const feedback = await old.query("select id, subject_kind, subject_id, reason from feedback")
  expect(feedback.rows).toEqual([
    {
      id: "44444444-4444-4444-8444-444444444402",
      subject_kind: "job",
      subject_id: "22222222-2222-4222-8222-222222222201",
      reason: "on-call",
    },
  ])
  const learnings = await old.query("select feedback_id from learnings")
  expect(learnings.rows).toEqual([{ feedback_id: "44444444-4444-4444-8444-444444444402" }])
})

test("the search that held added jobs goes, and the jobs stay pinned with their reviews and applications", async () => {
  await old.query(`
    insert into searches (id, name, criteria, template) values
      ('11111111-1111-4111-8111-111111111113', 'Added by you', '{"titles":["Design"],"sources":[]}', 'classic');
    insert into matches (search_id, job_id) values
      ('11111111-1111-4111-8111-111111111113', '22222222-2222-4222-8222-222222222203');
    update jobs set review = '${reviewed("added")}' where id = '22222222-2222-4222-8222-222222222203';
    insert into applications (job_id, stage) values ('22222222-2222-4222-8222-222222222203', 'applied');
  `)

  await migrate({ pool: old, until: "0015-old-search" })

  const searches = await old.query("select name from searches order by name")
  expect(searches.rows).toEqual([{ name: "Frontend" }, { name: "React" }])
  const { rows } = await old.query(
    `select j.title, j.pinned_at is not null as pinned, j.review->>'summary' as summary, a.stage
     from jobs j left join applications a on a.job_id = j.id order by j.title`,
  )
  expect(rows).toEqual([
    { title: "Design", pinned: true, summary: "added", stage: "applied" },
    { title: "Frontend", pinned: false, summary: "newer", stage: "interview" },
    { title: "React", pinned: false, summary: null, stage: "applied" },
  ])
})

const answered = [
  "Project experience using AWS",
  "Project experience using Firebase",
  "Removing unnecessary coding, creating innovation",
  "Proactively growing and expanding role",
  "Provide GitHub profile",
]
const shapes = [
  "Production experience with Kafka",
  "5+ years of experience with React.",
  "3 years in fintech",
  "Experience with large teams",
  "Experience using Figma",
  "Experience building design systems",
  "Ability to mentor engineers",
  "Knowledge of Docker",
  "Bachelor's degree in Computer Science",
  "Spring Boot",
  "Testing",
  "Link to your LinkedIn profile",
  "Portfolio of shipped work",
  "Submit a cover letter",
]
const oldFact = (requirement: string) => `Has ${requirement}, as the user confirmed when asked.`

test("facts saved from gap questions before are reworded or retired, keeping history and the answers", async () => {
  await migrate({ pool: old, until: "0020-no-trace" })
  const requirements = [...answered, ...shapes]
  await old.query(
    `insert into questions (requirement, asked_by, answer, answered_at)
     select r, 1, 'yes', now() from unnest($1::text[]) r`,
    [requirements],
  )
  await old.query(
    `with doc as (
       insert into documents (collection, origin, name, content_hash)
       select 'other', 'question', 'Your answer: ' || r, 'q ' || r from unnest($1::text[]) r
       returning id, name
     )
     insert into chunks (document_id, collection, text, embedding)
     select id, 'other', $2 || substring(name from 14) || $3, ${vector} from doc`,
    [requirements, "Has ", ", as the user confirmed when asked."],
  )
  const { rows: cited } = await old.query<{ id: string }>("select id from chunks where text = $1", [
    oldFact("Provide GitHub profile"),
  ])
  await old.query(`
    insert into jobs (id, source, external_id, url, title, company, posting, embedding, review) values
      ('22222222-2222-4222-8222-222222222221', 'remotive', '21', 'u', 'Platform', 'Quillstack', '{}', ${vector},
       '{"summary":"s","requirements":[{"text":"GitHub","status":"proven","evidence":[{"factId":"${cited[0].id}"}]}]}');
    with doc as (
      insert into documents (collection, origin, name, content_hash) values ('resume', 'upload', 'r', 'r1')
      returning id
    )
    insert into chunks (document_id, collection, text, embedding)
    select id, 'resume', '${oldFact("AWS")}', ${vector} from doc;
  `)

  await migrate({ pool: old, until: "0021-question-facts" })

  const { rows: now } = await old.query<{ requirement: string; text: string }>(
    `select substring(d.name from 14) as requirement, c.text from chunks c
     join documents d on d.id = c.document_id
     where d.origin = 'question' and c.retired_at is null
     order by 1`,
  )
  const expected = requirements
    .flatMap((requirement) => {
      const gap = gapOf(requirement)
      return gap.kind === "ask" ? [{ requirement, text: gap.fact }] : []
    })
    .sort((a, b) => (a.requirement < b.requirement ? -1 : 1))
  expect(now).toEqual(expected)
  expect(
    now
      .filter((row) => answered.includes(row.requirement))
      .map((row) => row.text)
      .sort(),
  ).toEqual([
    "Has experience proactively growing and expanding role",
    "Has experience removing unnecessary coding, creating innovation",
    "Has used AWS in a project",
    "Has used Firebase in a project",
  ])

  const { rows: history } = await old.query<{ retired: boolean; replaced: boolean }>(
    `select c.retired_at is not null as retired,
            exists (select 1 from chunks n where n.replaces = c.id) as replaced
     from chunks c join documents d on d.id = c.document_id
     where d.origin = 'question' and c.text like '%, as the user confirmed when asked.'`,
  )
  expect(history).toHaveLength(requirements.length)
  expect(history.every((row) => row.retired)).toBe(true)
  expect(history.filter((row) => row.replaced)).toHaveLength(expected.length)

  const { rows: answers } = await old.query(
    "select count(*)::int as n from questions where answer = 'yes'",
  )
  expect(answers).toEqual([{ n: requirements.length }])
  const { rows: stale } = await old.query(
    "select review_stale from jobs where id = '22222222-2222-4222-8222-222222222221'",
  )
  expect(stale).toEqual([{ review_stale: true }])
  const { rows: elsewhere } = await old.query("select retired_at from chunks where text = $1", [
    oldFact("AWS"),
  ])
  expect(elsewhere).toEqual([{ retired_at: null }])
})

test("repositories read before entries existed each become a project holding their facts", async () => {
  await migrate({ pool: old, until: "0022-entries" })
  await old.query(`
    with docs as (
      insert into documents (collection, origin, name, content_hash, added_at) values
        ('github', 'github', 'S0vers/next-i18n-starter', 'g1', now() - interval '2 days'),
        ('github', 'github', 's0vers/next-i18n-starter', 'g2', now() - interval '1 day'),
        ('github', 'github', 'someone/dotfiles', 'g3', now()),
        ('resume', 'upload', 'resume.pdf', 'r9', now())
      returning id, content_hash
    )
    insert into chunks (document_id, collection, text, embedding)
    select id, case when content_hash = 'r9' then 'resume' else 'github' end,
           'fact of ' || content_hash, ${vector}
    from docs where content_hash <> 'g3';
  `)

  await migrate({ pool: old, until: "0023-repository-entries" })

  const { rows } = await old.query(
    `select e.title, e.link, array_agg(c.text order by c.text) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id`,
  )
  expect(rows).toEqual([
    {
      title: "next-i18n-starter",
      link: "https://github.com/s0vers/next-i18n-starter",
      facts: ["fact of g1", "fact of g2"],
    },
  ])
})

test("applications stored before their history get only the stages their current stage proves", async () => {
  await migrate({ pool: old, until: "0025-no-search-template" })
  await old.query(`
    delete from applications;
    insert into jobs (id, source, external_id, url, title, company, posting, embedding) values
      ('22222222-2222-4222-8222-222222222231', 'remotive', '31', 'u', 'Offer', 'A', '{}', ${vector}),
      ('22222222-2222-4222-8222-222222222232', 'remotive', '32', 'u', 'Interview', 'B', '{}', ${vector}),
      ('22222222-2222-4222-8222-222222222233', 'remotive', '33', 'u', 'Rejected', 'C', '{}', ${vector}),
      ('22222222-2222-4222-8222-222222222234', 'remotive', '34', 'u', 'Written', 'D', '{}', ${vector});
    insert into applications (job_id, stage) values
      ('22222222-2222-4222-8222-222222222231', 'offer'),
      ('22222222-2222-4222-8222-222222222232', 'interview'),
      ('22222222-2222-4222-8222-222222222233', 'rejected'),
      ('22222222-2222-4222-8222-222222222234', 'written');
  `)

  await migrate({ pool: old, until: "0026-stage-changes" })

  const { rows } = await old.query(
    `select j.title, array_agg(c.stage order by c.stage) as stages, bool_and(c.changed_at is null) as undated
     from stage_changes c join applications a on a.id = c.application_id join jobs j on j.id = a.job_id
     group by j.title order by j.title`,
  )
  expect(rows).toEqual([
    { title: "Interview", stages: ["applied", "interview"], undated: true },
    { title: "Offer", stages: ["applied", "interview", "offer"], undated: true },
    { title: "Rejected", stages: ["rejected"], undated: true },
    { title: "Written", stages: ["written"], undated: true },
  ])
})

test("keys stored whole before they were shortened are shortened in messages, titles and facts, and nothing else changes", async () => {
  await migrate({ pool: old, until: "0029-job-groups" })
  const openai = "sk-a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q"
  const anthropic = `sk-ant-api03-${"Zm9v".repeat(8)}g5MA`
  const google = `AIza${"x9".repeat(17)}Ab`
  const github = `ghp_${"a1".repeat(18)}`
  const fineGrained = `github_pat_${"B2_".repeat(12)}zz`
  const gateway = "Gw7long0unshaped0gateway0secret"
  await old.query(`
    insert into threads (id, kind, title) values ('77777777-7777-4777-8777-777777777701', 'general', 'Keys');
    insert into messages (thread_id, role, text) values
      ('77777777-7777-4777-8777-777777777701', 'user', '${openai} and https://api.gateway.example/'),
      ('77777777-7777-4777-8777-777777777701', 'user', 'keys ${anthropic}, ${google}; ${github} ${fineGrained}'),
      ('77777777-7777-4777-8777-777777777701', 'agent', 'Paste a token starting github_pat_… or ghp_…, at a task-runner.');
    insert into settings (key, value) values ('apiKey', '"${gateway}"');
    insert into threads (id, kind, title) values ('77777777-7777-4777-8777-777777777702', 'general', 'About ${gateway}');
    insert into messages (thread_id, role, text, reasoning, tool, result) values
      ('77777777-7777-4777-8777-777777777702', 'agent', 'Read it', 'saw ${gateway}',
       '{"name": "fetch_page", "input": {"url": "https://x.example/?key=${gateway}"}, "output": "${openai}"}',
       '{"skill": "import_document", "ok": true, "output": {"facts": ["Key ${gateway}"]}}');
    insert into documents (id, collection, origin, name, content_hash)
      values ('77777777-7777-4777-8777-777777777703', 'other', 'chat', 'answer', 'k1');
    insert into chunks (document_id, collection, text, embedding)
      values ('77777777-7777-4777-8777-777777777703', 'other', 'Uses gateway key ${gateway} and ${github}', ${vector}),
             ('77777777-7777-4777-8777-777777777703', 'other', 'Commit 3f9a2b7c1d4e5f60718293a4b5c6d7e8f9012345 shipped', ${vector});
  `)

  await migrate({ pool: old, until: "0030-short-keys" })

  const { rows } = await old.query(
    "select text from messages where thread_id = '77777777-7777-4777-8777-777777777701' order by role, length(text)",
  )
  expect(rows.map((row) => row.text)).toEqual([
    "Paste a token starting github_pat_… or ghp_…, at a task-runner.",
    "sk-a1B2…5P6q and https://api.gateway.example/",
    "keys sk-ant-…g5MA, AIzax9x…x9Ab; ghp_a1a…a1a1 github_…2_zz",
  ])
  const stored = JSON.stringify([
    (await old.query("select text, reasoning, tool, result from messages")).rows,
    (await old.query("select title from threads")).rows,
    (await old.query("select text from chunks")).rows,
  ])
  expect(stored).not.toContain(gateway)
  expect(stored).not.toContain(openai)
  expect(stored).not.toContain(github)
  expect(stored).toContain("About Gw7long…cret")
  expect(stored).toContain("Uses gateway key Gw7long…cret and ghp_a1a…a1a1")
  expect(stored).toContain("3f9a2b7c1d4e5f60718293a4b5c6d7e8f9012345")
  expect(
    (await old.query("select search from chunks where text like 'Uses%'")).rows[0].search,
  ).not.toContain("gw7long0unshaped0gateway0secret")
})

test("repositories placed ahead of the resume move among its projects, and nothing else changes", async () => {
  await migrate({ pool: old, until: "0029-job-groups" })
  await old.query(`
    delete from documents;
    insert into documents (id, collection, origin, name, content_hash, added_at) values
      ('33333333-3333-4333-8333-333333333301', 'resume', 'upload', 'resume.pdf', 'p1', now() - interval '1 hour'),
      ('33333333-3333-4333-8333-333333333302', 'github', 'github', 'rowan-ashby/quill-ui', 'p2', now()),
      ('33333333-3333-4333-8333-333333333303', 'github', 'github', 'rowan-ashby/tide-tables', 'p3', now());
    insert into entries (kind, position, title, document_id, hidden) values
      ('project', 1, 'quill-ui', '33333333-3333-4333-8333-333333333302', false),
      ('project', 2, 'tide-tables', '33333333-3333-4333-8333-333333333303', true),
      ('summary', 3, 'Summary', '33333333-3333-4333-8333-333333333301', false),
      ('skills', 4, 'Frontend', '33333333-3333-4333-8333-333333333301', false),
      ('role', 5, 'Engineer', '33333333-3333-4333-8333-333333333301', false),
      ('project', 6, 'Parish Inbox', '33333333-3333-4333-8333-333333333301', false),
      ('education', 7, 'State University', '33333333-3333-4333-8333-333333333301', false);
  `)

  await migrate({ pool: old, until: "0031-repository-places" })

  const { rows } = await old.query("select title, hidden from entries order by position")
  expect(rows).toEqual([
    { title: "Summary", hidden: false },
    { title: "Frontend", hidden: false },
    { title: "Engineer", hidden: false },
    { title: "Parish Inbox", hidden: false },
    { title: "quill-ui", hidden: false },
    { title: "tide-tables", hidden: true },
    { title: "State University", hidden: false },
  ])
})

test("Remotive jobs its short list closed open again, for their own pages to decide", async () => {
  await migrate({ pool: old, until: "0032-retrieval-use" })
  await old.query(`
    delete from jobs;
    insert into jobs (source, external_id, url, title, company, posting, embedding, closed_at) values
      ('remotive', '1', 'https://remotive.com/1', 'Frontend', 'Co', '{}', ${vector}, now()),
      ('remotive', '2', 'https://remotive.com/2', 'Backend', 'Co', '{}', ${vector}, null),
      ('arbeitnow', '3', 'https://www.arbeitnow.com/3', 'Design', 'Co', '{}', ${vector}, now());
    insert into jobs (source, external_id, url, title, company, posting, embedding, closed_at, group_key) values
      ('remotive', '4', 'https://remotive.com/4', 'Data', 'Co', '{}', ${vector}, now(), 'co data'),
      ('arbeitnow', '5', 'https://www.arbeitnow.com/5', 'Data', 'Co', '{}', ${vector}, null, 'co data');
  `)

  await migrate({ pool: old, until: "0033-remotive-reopened" })

  const { rows } = await old.query(
    "select external_id, closed_at is not null as closed from jobs order by external_id",
  )
  expect(rows).toEqual([
    { external_id: "1", closed: false },
    { external_id: "2", closed: false },
    { external_id: "3", closed: true },
    { external_id: "4", closed: true },
    { external_id: "5", closed: false },
  ])
})

test("facts saved from gap questions that read as nonsense are reworded, and the rest kept", async () => {
  await migrate({ pool: old, until: "0033-remotive-reopened" })
  const saved = [
    "Assume leadership of new projects",
    "Minimum 3 years of Ruby on Rails",
    "At least 2 years of experience in Go",
    "Based in Latin America",
    "Advanced English and Spanish proficiency (C1 - C2)",
    "Ruby on Rails",
    "Algorithms and data structures",
    "Test automation",
    "Design systems",
    "Use of Kubernetes",
    "Lead generation",
    "Support experience",
    "English proficiency",
  ]
  await old.query("delete from documents")
  for (const requirement of saved)
    await old.query(
      `with doc as (
         insert into documents (collection, origin, name, content_hash)
         values ('other', 'question', 'Your answer: ' || $1, md5($1)) returning id
       )
       insert into chunks (document_id, collection, text, embedding)
       select id, 'other', 'Has worked with ' || $1, ${vector} from doc`,
      [requirement],
    )

  await migrate({ pool: old, until: "0034-gap-facts" })

  const { rows } = await old.query<{ requirement: string; text: string }>(
    `select substring(d.name from 14) as requirement, c.text from chunks c
     join documents d on d.id = c.document_id where c.retired_at is null order by 1`,
  )
  expect(Object.fromEntries(rows.map((row) => [row.requirement, row.text]))).toEqual({
    "Advanced English and Spanish proficiency (C1 - C2)":
      "Has advanced English and Spanish proficiency (C1 - C2)",
    "Algorithms and data structures": "Has worked with Algorithms and data structures",
    "Assume leadership of new projects": "Can assume leadership of new projects",
    "At least 2 years of experience in Go": "Has 2 years of experience in Go",
    "Based in Latin America": "Is based in Latin America",
    "Minimum 3 years of Ruby on Rails": "Has 3 years of experience with Ruby on Rails",
    "Ruby on Rails": "Has worked with Ruby on Rails",
    "Test automation": "Has worked with Test automation",
    "Design systems": "Has worked with Design systems",
    "Use of Kubernetes": "Has worked with Use of Kubernetes",
    "Lead generation": "Has worked with Lead generation",
    "Support experience": "Has worked with Support experience",
    "English proficiency": "Has English proficiency",
  })
  const { rows: replaced } = await old.query(
    "select count(*)::int as n from chunks where replaces is not null",
  )
  expect(replaced).toEqual([{ n: 6 }])
})

test("jobs added before added_at are marked: a paste, and what an add task kept", async () => {
  await migrate({ pool: old, until: "0032-retrieval-use" })
  await old.query(`
    insert into jobs (id, source, external_id, url, title, company, posting, embedding, first_seen_at) values
      ('88888888-8888-4888-8888-888888888801', 'pasted', 'p1', 'u', 'Pasted', 'A', '{}', ${vector}, '2026-11-01'),
      ('88888888-8888-4888-8888-888888888802', 'remotive', 'r1', 'u', 'Linked', 'B', '{}', ${vector}, '2026-11-01'),
      ('88888888-8888-4888-8888-888888888803', 'remotive', 'r2', 'u', 'In a batch', 'C', '{}', ${vector}, '2026-11-01'),
      ('88888888-8888-4888-8888-888888888804', 'remotive', 'r3', 'u', 'Found by a search', 'D', '{}', ${vector}, '2026-11-01'),
      ('88888888-8888-4888-8888-888888888805', 'remotive', 'r4', 'u', 'Owner of a role', 'E', '{}', ${vector}, '2026-10-01'),
      ('88888888-8888-4888-8888-888888888806', 'pasted', 'p2', 'u', 'Pasted copy of a role', 'E', '{}', ${vector}, '2026-11-02');
    update jobs set group_key = 'e|role|place|1'
    where id in ('88888888-8888-4888-8888-888888888805', '88888888-8888-4888-8888-888888888806');
    insert into tasks (kind, state, created_at, result) values
      ('add_job', 'done', '2026-11-20', '{"jobId": "88888888-8888-4888-8888-888888888802"}'),
      ('add_job', 'done', '2026-11-21',
       '{"links": [{"link": "x", "state": "added", "jobId": "88888888-8888-4888-8888-888888888803"},
                   {"link": "y", "state": "failed"}]}');
  `)

  await migrate({ pool: old, until: "0036-added-jobs" })

  const { rows } = await old.query(
    "select title, added_at::date::text as added from jobs where id::text like '88888888%' order by title",
  )
  expect(rows).toEqual([
    { title: "Found by a search", added: null },
    { title: "In a batch", added: "2026-11-21" },
    { title: "Linked", added: "2026-11-20" },
    { title: "Owner of a role", added: "2026-11-02" },
    { title: "Pasted", added: "2026-11-01" },
    { title: "Pasted copy of a role", added: null },
  ])
})

const failingFirst = (pool: Pool, ...errors: Error[]) =>
  ({
    connect: () => {
      const error = errors.shift()
      return error ? Promise.reject(error) : pool.connect()
    },
  }) as unknown as Pool

const coded = (code: string, message: string) => Object.assign(new Error(message), { code })

test("migrating waits while the database is starting up or refusing connections, then applies", async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    await migrateWhenReady({
      pool: failingFirst(
        pool,
        coded("57P03", "the database system is starting up"),
        coded("ECONNREFUSED", "connect ECONNREFUSED 127.0.0.1:5432"),
      ),
      waits: [0, 0, 0],
    })
    expect(warned).toHaveBeenCalledTimes(2)
  } finally {
    warned.mockRestore()
    await pool.end()
  }
})

test("migrating gives up once its waits run out, and never waits on any other error", async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const starting = coded("57P03", "the database system is starting up")
    await expect(
      migrateWhenReady({ pool: failingFirst(pool, starting, starting), waits: [0] }),
    ).rejects.toBe(starting)
    const denied = coded("28P01", "password authentication failed")
    await expect(
      migrateWhenReady({ pool: failingFirst(pool, denied), waits: [0, 0] }),
    ).rejects.toBe(denied)
    expect(warned).toHaveBeenCalledTimes(1)
  } finally {
    warned.mockRestore()
    await pool.end()
  }
})

const posted = (team: string) =>
  JSON.stringify({
    description: [
      `Ottervale makes scheduling software for clinics, and the ${team} team owns what patients see.`,
      "You will build pages in React and TypeScript, review code with the other engineers, and ship often.",
      "We ask for five years of frontend work and a habit of writing tests before the code they check.",
    ].join(" "),
  })

test("grouping the jobs stored before groups moves a member's review, application and chats to the oldest", async () => {
  await query(`
    insert into jobs (id, source, external_id, url, title, company, location, posting, embedding,
                      first_seen_at, review, reviewed_at, pinned_at) values
      ('66666666-6666-4666-8666-666666666601', 'companies', 'c1', 'https://board/1', 'Frontend Engineer',
       'Ottervale', 'Porto', '${posted("booking")}', ${vector}, '2026-11-01', null, null, null),
      ('66666666-6666-4666-8666-666666666602', 'jobicy', 'j1', 'https://jobicy/1', 'Frontend Engineer',
       'Ottervale Ltd', 'Porto, Portugal', '${posted("booking")}', ${vector}, '2026-11-02',
       '${reviewed("member review")}', '2026-11-03', '2026-11-03'),
      ('66666666-6666-4666-8666-666666666603', 'remotive', 'r1', 'https://remotive/1', 'Frontend Engineer',
       'Ottervale', 'Porto', '${posted("booking")}', ${vector}, '2026-11-04', null, null, null),
      ('66666666-6666-4666-8666-666666666604', 'companies', 'c2', 'https://board/2', 'Backend Engineer',
       'Ottervale', 'Porto', '${posted("billing")}', ${vector}, '2026-11-01', null, null, null),
      ('66666666-6666-4666-8666-666666666605', 'himalayas', 'h2', 'https://himalayas/2', 'Backend Engineer',
       'Ottervale', 'Porto', '${posted("billing")}', ${vector}, '2026-11-02', null, null, null);
    insert into applications (job_id, stage) values
      ('66666666-6666-4666-8666-666666666602', 'interview'),
      ('66666666-6666-4666-8666-666666666604', 'applied'),
      ('66666666-6666-4666-8666-666666666605', 'written');
    insert into threads (kind, subject_id, title, created_at) values
      ('job', '66666666-6666-4666-8666-666666666601', 'Frontend Engineer at Ottervale', '2026-11-05'),
      ('job', '66666666-6666-4666-8666-666666666603', 'Frontend Engineer at Ottervale (Remotive)', '2026-11-06');
    insert into feedback (subject_kind, subject_id, verdict, reason) values
      ('job', '66666666-6666-4666-8666-666666666603', 'unfit', 'too far');
  `)

  await groupJobs()

  const jobs = await query(
    `select j.id, j.review->>'summary' as review, j.pinned_at is not null as pinned, a.stage,
            (select array_agg(s.stage order by s.stage) from stage_changes s
             where s.application_id = a.id) as history
     from jobs j left join applications a on a.job_id = j.id
     where j.id::text like '66666666%' order by j.id`,
  )
  expect(jobs).toEqual([
    {
      id: "66666666-6666-4666-8666-666666666601",
      review: "member review",
      pinned: true,
      stage: "interview",
      history: ["interview"],
    },
    {
      id: "66666666-6666-4666-8666-666666666602",
      review: null,
      pinned: false,
      stage: null,
      history: null,
    },
    {
      id: "66666666-6666-4666-8666-666666666603",
      review: null,
      pinned: false,
      stage: null,
      history: null,
    },
    {
      id: "66666666-6666-4666-8666-666666666604",
      review: null,
      pinned: false,
      stage: "applied",
      history: ["applied"],
    },
    {
      id: "66666666-6666-4666-8666-666666666605",
      review: null,
      pinned: false,
      stage: "written",
      history: ["written"],
    },
  ])
  expect(
    await query(
      `select kind, subject_id, title from threads where title like 'Frontend Engineer at Ottervale%' order by title`,
    ),
  ).toEqual([
    {
      kind: "job",
      subject_id: "66666666-6666-4666-8666-666666666601",
      title: "Frontend Engineer at Ottervale",
    },
    { kind: "general", subject_id: null, title: "Frontend Engineer at Ottervale (Remotive)" },
  ])
  expect(await query("select subject_id, reason from feedback where reason = 'too far'")).toEqual([
    { subject_id: "66666666-6666-4666-8666-666666666601", reason: "too far" },
  ])
  const keys = await query<{ id: string; group_key: string }>(
    "select id, group_key from jobs where id::text like '66666666%' order by id",
  )
  expect(new Set(keys.slice(0, 3).map((row) => row.group_key)).size).toBe(1)
  expect(keys[3].group_key).not.toBe(keys[4].group_key)
})
