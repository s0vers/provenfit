import { Client, Pool } from "pg"
import { afterAll, beforeAll, expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { migrate } from "@/lib/db/migrate"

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
    "searches",
    "settings",
    "tasks",
    "threads",
  ])
})

test("migrating twice applies each migration once", async () => {
  await migrate()
  const [{ count }] = await query<{ count: string }>("select count(*) from migrations")
  expect(count).toBe("20")
})

test("a task keeps no trace: its messages are the record of a turn", async () => {
  const columns = await query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_name = 'tasks'",
  )
  expect(columns.map((column) => column.column_name)).not.toContain("trace")
})

test("a document must belong to a known collection", async () => {
  await expect(
    query(
      "insert into documents (collection, origin, name, content_hash) values ('unknown', 'upload', 'x', 'h')",
    ),
  ).rejects.toThrow(/documents_collection_check/)
})

// A database of its own, migrated only as far as the shape a migration starts from, then seeded and moved on.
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
    // A date that is not a date leaves the day the job was first seen.
    {
      title: "Design",
      rank: 0,
      note: null,
      summary: null,
      review_stale: false,
      posted: "2026-11-03",
    },
    // The best rank with its note, and the newest review with its stale mark.
    {
      title: "Frontend",
      rank: expect.closeTo(0.9, 5),
      note: "moved",
      summary: "newer",
      review_stale: true,
      posted: "2026-10-01",
    },
    // A date after the job was first seen counts as the day it was first seen.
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
  // The shape before: one application per match. Rebuilt here as 0012 left it.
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
      // The ATS result was for the older resume, which this one replaced, so it goes with it.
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
    -- Left behind by a search that was deleted: it points at no match.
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
