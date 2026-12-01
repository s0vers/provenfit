import { beforeEach, expect, test, vi } from "vitest"

import {
  currentDocument,
  findDocument,
  saveAtsResult,
  saveDocument,
  savePrep,
  setStage,
} from "@/lib/applications"
import { query } from "@/lib/db/client"
import { groupJobs, ownerOf, roleOf, settleGroupsOf, textOverlap } from "@/lib/jobs/group"
import {
  findJob,
  findJobByLink,
  findPastedJob,
  jobById,
  jobNote,
  pinJob,
  storedPosting,
} from "@/lib/jobs/job"
import { jobRow, listJobs } from "@/lib/jobs/list"
import { addMatches, rankAround, rankJobs } from "@/lib/jobs/matches"
import type { Posting } from "@/lib/jobs/posting"
import { currentReview, findReview, saveReview } from "@/lib/jobs/review"
import { markClosed, savePostings } from "@/lib/jobs/save"
import { trimJobs } from "@/lib/jobs/trim"
import { rejectJob, withdrawRejection } from "@/lib/learning/feedback"
import { jobThread } from "@/lib/threads"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const body = (team: string) =>
  [
    `Quillstack builds invoicing software for small firms, and the ${team} team owns the screens customers use every day.`,
    "You will build components in React and TypeScript, review code with the other engineers, and ship to production several times a week.",
    "We ask for five years of frontend work, care for accessibility, and a habit of writing tests before the code they check.",
    "We pay well, work from anywhere in Europe, and meet in Lisbon twice a year for a week of planning together.",
  ].join("\n")

const otherRole = body("payments").replace(
  /You will.*/,
  "You will run the billing services in Go and Postgres, and answer the pager one week in six.",
)

const posting = (fields: Partial<Posting> & { source: string; externalId: string }): Posting => ({
  title: "Senior Frontend Engineer",
  company: "Quillstack",
  location: "Lisbon",
  remote: false,
  salary: "",
  postedAt: "",
  description: body("design system"),
  url: `https://${fields.source}.example/${fields.externalId}`,
  tags: [],
  ...fields,
})

const review = (summary: string) => ({
  summary,
  requirements: [
    { text: "React", must: true, status: "proven" as const, reason: "Uses React", evidence: [] },
  ],
})

const resume = { sections: [{ heading: "Resume", kind: "plain" as const, lines: [], entries: [] }] }

beforeEach(async () => {
  await query("truncate jobs, threads, feedback, learnings, searches cascade")
})

const idOf = async (source: string) => {
  const [row] = await query<{ id: string }>("select id from jobs where source = $1", [source])
  return row.id
}

test("a role is its company, title and first place, with only spelling set aside", () => {
  const role = (company: string, title: string, location: string) =>
    roleOf({ company, title, location })
  expect(role("Quillstack GmbH", "Senior Frontend Engineer (m/w/d)", "Berlin, Germany")).toBe(
    role("quillstack", "Senior Frontend Engineer", "Berlin"),
  )
  expect(role("Halter", "Regional Sales Lead (Kansas)", "USA")).not.toBe(
    role("Halter", "Regional Sales Lead (Oklahoma)", "USA"),
  )
  expect(role("Quillstack", "Staff Frontend Engineer", "Lisbon")).not.toBe(
    role("Quillstack", "Senior Frontend Engineer", "Lisbon"),
  )
  expect(role("LastPass", "Senior Frontend Engineer", "Remote - Hungary")).toBe(
    role("LastPass", "Senior Frontend Engineer", "Hungary"),
  )
  expect(role("Orion", "DevOps", "USA")).toBe(role("Orion", "DevOps", "United States"))
  expect(role("Mozilla", "Staff Engineer", "")).toBe(role("Mozilla", "Staff Engineer", "Remote"))
  expect(role("Mozilla", "Staff Engineer", "")).not.toBe(
    role("Mozilla", "Staff Engineer", "Remote France"),
  )
})

test("text overlap is the share of the shorter text's five-word runs found in the other", () => {
  expect(textOverlap(body("design system"), `${body("design system")}\nApply on our site.`)).toBe(1)
  expect(textOverlap(body("design system"), otherRole)).toBeLessThan(0.9)
  expect(textOverlap("too short", "too short")).toBe(0)
})

test("one role on two sources is one row, owned by the oldest, crediting the other source", async () => {
  await savePostings([posting({ source: "companies", externalId: "ashby:quillstack:1" })])
  const { saved, alreadySeen, jobIds } = await savePostings([
    posting({
      source: "arbeitnow",
      externalId: "a1",
      description: `${body("design system")}\nApply now.`,
    }),
  ])
  const owner = await idOf("companies")
  expect({ saved, alreadySeen, jobIds }).toEqual({ saved: 0, alreadySeen: 1, jobIds: [owner] })

  const { rows } = await listJobs({ shelf: "listed", sort: "rank" }, null, 50)
  expect(rows.map((row) => [row.jobId, row.alsoOn])).toEqual([
    [owner, [{ label: "Arbeitnow", url: "https://arbeitnow.example/a1" }]],
  ])
  const bySource = await listJobs({ shelf: "listed", sort: "rank", source: "arbeitnow" }, null, 50)
  expect(bySource.rows.map((row) => row.jobId)).toEqual([owner])
  expect((await jobById(await idOf("arbeitnow")))?.alsoOn).toEqual([
    { label: "Arbeitnow", url: "https://arbeitnow.example/a1" },
  ])
})

test("another place, another seniority or another text at one company stays its own row", async () => {
  await savePostings([
    posting({ source: "companies", externalId: "1" }),
    posting({ source: "jobicy", externalId: "2", location: "Berlin" }),
    posting({ source: "himalayas", externalId: "3", title: "Staff Frontend Engineer" }),
    posting({ source: "remotive", externalId: "4", description: otherRole }),
  ])
  const { rows } = await listJobs({ shelf: "listed", sort: "rank" }, null, 50)
  expect(rows).toHaveLength(4)
  const keys = await query<{ group_key: string }>("select group_key from jobs order by group_key")
  expect(new Set(keys.map((row) => row.group_key)).size).toBe(4)
  expect(keys.map((row) => row.group_key.split("\n").at(-1)).sort()).toEqual(["1", "1", "1", "2"])
})

test("pasted text that is nearly a stored posting finds that posting", async () => {
  await savePostings([posting({ source: "remotive", externalId: "r1" })])
  const { saved, jobIds } = await savePostings([
    posting({
      source: "pasted",
      externalId: "hash",
      url: "",
      description: `${body("design system")} `,
    }),
  ])
  expect(saved).toBe(0)
  expect(jobIds).toEqual([await idOf("remotive")])
  expect(await findPastedJob("hash")).toBe(await idOf("remotive"))
})

test("every path that takes a job id reads and writes the role's owner", async () => {
  await savePostings([posting({ source: "companies", externalId: "1" })])
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  const owner = await idOf("companies")
  const member = await idOf("remotive")
  await query("insert into searches (id, name, criteria) values ($1, 'Frontend', $2)", [
    "11111111-1111-4111-8111-111111111111",
    JSON.stringify({ titles: ["Frontend"], sources: [] }),
  ])

  expect(await ownerOf(member)).toBe(owner)
  expect((await findJob(member))?.id).toBe(owner)
  expect((await jobById(member))?.job.id).toBe(owner)
  expect((await jobRow(member))?.jobId).toBe(owner)
  expect(await storedPosting(member)).toMatchObject({ url: "https://companies.example/1" })
  expect(await jobNote(member)).toContain(`Job id: ${owner}`)
  expect(await findJobByLink("https://remotive.example/2")).toBe(owner)

  await pinJob(member, true)
  await saveReview(member, review("fits"))
  expect((await findReview(member))?.summary).toBe("fits")
  expect((await currentReview(member))?.summary).toBe("fits")
  await saveDocument(member, "resume", resume, [])
  expect(await findDocument(member, "resume")).toEqual(resume)
  expect((await currentDocument(member, "resume"))?.document).toEqual(resume)
  await saveAtsResult(member, "resume", { found: 1 })
  expect(await savePrep(member, { questions: [] })).toBe(true)
  await setStage(member, "applied")
  await rejectJob(member, "on-call")
  const thread = await jobThread(member)
  await addMatches("11111111-1111-4111-8111-111111111111", [member])
  await rankAround(member)

  expect(
    await query(
      `select j.source, j.pinned_at is not null as pinned, j.review->>'summary' as review,
              a.stage, a.ats_result is not null as ats, a.interview_prep is not null as prep,
              (select count(*)::int from feedback f where f.subject_id = j.id) as verdicts,
              (select count(*)::int from threads t where t.subject_id = j.id) as chats,
              (select count(*)::int from matches m where m.job_id = j.id) as found
       from jobs j left join applications a on a.job_id = j.id order by j.source`,
    ),
  ).toEqual([
    {
      source: "companies",
      pinned: true,
      review: "fits",
      stage: "applied",
      ats: true,
      prep: true,
      verdicts: 1,
      chats: 1,
      found: 1,
    },
    {
      source: "remotive",
      pinned: false,
      review: null,
      stage: null,
      ats: false,
      prep: false,
      verdicts: 0,
      chats: 0,
      found: 0,
    },
  ])
  expect(thread).toBe(await jobThread(owner))
  await withdrawRejection(member)
  expect(await query("select id from feedback")).toEqual([])
})

const snapshot = () =>
  query(
    `select j.source, j.closed_at is not null as closed, j.pinned_at is not null as pinned,
            j.review->>'summary' as review, a.stage,
            (select array_agg(s.stage order by s.changed_at, s.stage) from stage_changes s
             where s.application_id = a.id) as history,
            (select array_agg(t.title order by t.title) from threads t
             where t.kind = 'job' and t.subject_id = j.id) as chats,
            (select array_agg(f.reason) from feedback f where f.subject_id = j.id) as verdicts,
            (select count(*)::int from matches m where m.job_id = j.id) as found
     from jobs j left join applications a on a.job_id = j.id order by j.source`,
  )

test("when the owner closes everything moves to the next open job, and back when it reopens", async () => {
  await savePostings([posting({ source: "companies", externalId: "ashby:quillstack:1" })])
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  const member = await idOf("remotive")
  await query("insert into searches (id, name, criteria) values ($1, 'Frontend', $2)", [
    "11111111-1111-4111-8111-111111111111",
    JSON.stringify({ titles: ["Frontend"], sources: [] }),
  ])
  await addMatches("11111111-1111-4111-8111-111111111111", [member])
  await pinJob(member, true)
  await saveReview(member, review("fits"))
  await saveDocument(member, "resume", resume, [])
  await setStage(member, "applied")
  await rejectJob(member, "on-call")
  await jobThread(member)

  const held = (source: string, closed: boolean) => ({
    source,
    closed,
    pinned: true,
    review: "fits",
    stage: "applied",
    history: ["written", "applied"],
    chats: ["Senior Frontend Engineer at Quillstack"],
    verdicts: ["on-call"],
    found: 1,
  })
  const empty = (source: string, closed: boolean) => ({
    source,
    closed,
    pinned: false,
    review: null,
    stage: null,
    history: null,
    chats: null,
    verdicts: null,
    found: 0,
  })

  await markClosed(await idOf("companies"))
  expect(await snapshot()).toEqual([empty("companies", true), held("remotive", false)])
  expect(
    (await listJobs({ shelf: "unfit", sort: "rank" }, null, 50)).rows.map((row) => row.jobId),
  ).toEqual([member])

  await savePostings([posting({ source: "companies", externalId: "ashby:quillstack:1" })])
  expect(await snapshot()).toEqual([held("companies", false), empty("remotive", false)])

  await markClosed(await idOf("companies"))
  const closedAgain = await snapshot()
  expect(closedAgain).toEqual([empty("companies", true), held("remotive", false)])

  await settleGroupsOf([member])
  await settleGroupsOf([member])
  await groupJobs()
  expect(await snapshot()).toEqual(closedAgain)
})

test("a role closes only when every source has closed it", async () => {
  await savePostings([posting({ source: "companies", externalId: "1" })])
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  await markClosed(await idOf("companies"))
  expect((await listJobs({ shelf: "closed", sort: "rank" }, null, 50)).rows).toEqual([])
  await markClosed(await idOf("remotive"))
  expect(
    (await listJobs({ shelf: "closed", sort: "rank" }, null, 50)).rows.map((row) => row.jobId),
  ).toEqual([await idOf("companies")])
})

const ranks = () =>
  query<{ source: string; rank: number }>(
    "select source, rank::float8 as rank from jobs order by source",
  )

test("ranking takes only owners on the listed shelf, from every path that ranks", async () => {
  await savePostings([posting({ source: "companies", externalId: "1" })])
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  await savePostings([
    posting({ source: "jobicy", externalId: "3", title: "Staff Frontend Engineer" }),
  ])
  await query("update jobs set first_seen_at = now() - interval '60 days' where source = 'jobicy'")
  await query("update jobs set rank = -1")

  await rankJobs()
  expect(await ranks()).toEqual([
    { source: "companies", rank: 0 },
    { source: "jobicy", rank: -1 },
    { source: "remotive", rank: -1 },
  ])

  await query("update jobs set rank = -1")
  await query("update jobs set first_seen_at = now() where source = 'jobicy'")
  await rankAround(await idOf("remotive"))
  expect(await ranks()).toEqual([
    { source: "companies", rank: -1 },
    { source: "jobicy", rank: 0 },
    { source: "remotive", rank: -1 },
  ])
})

test("a source left with nothing after the moves is trimmed, and the owner still credits it", async () => {
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  const member = await idOf("remotive")
  await saveReview(member, review("fits"))
  await query(
    `update jobs set first_seen_at = now() - interval '200 days', closed_at = now() - interval '120 days'
     where id = $1`,
    [member],
  )
  await savePostings([posting({ source: "companies", externalId: "1" })])
  const owner = await idOf("companies")
  expect(await ownerOf(member)).toBe(owner)
  expect((await findReview(owner))?.summary).toBe("fits")

  expect(await trimJobs()).toBe(1)
  const [trimmed] = await query<{ embedding: boolean; review: boolean }>(
    "select embedding is null as embedding, review is null as review from jobs where id = $1",
    [member],
  )
  expect(trimmed).toEqual({ embedding: true, review: true })
  expect((await jobById(owner))?.alsoOn).toEqual([
    { label: "Remotive", url: "https://remotive.example/2" },
  ])
})

test("grouping never compares against a trimmed job's empty description", async () => {
  await savePostings([posting({ source: "remotive", externalId: "2" })])
  await query("update jobs set posting = posting - 'description', embedding = null")
  await savePostings([posting({ source: "companies", externalId: "1" })])
  const keys = await query<{ key: string }>(
    "select split_part(group_key, E'\n', 4) as key from jobs order by source",
  )
  expect(keys).toEqual([{ key: "2" }, { key: "1" }])

  await savePostings([posting({ source: "jobicy", externalId: "3" })])
  expect(await ownerOf(await idOf("jobicy"))).toBe(await idOf("companies"))
})

test("a source the user moved back carries that onto the role's owner when the two are grouped", async () => {
  await savePostings([posting({ source: "remotive", externalId: "7" })])
  await query("update jobs set apply_kept = true")
  await savePostings([posting({ source: "companies", externalId: "ashby:quillstack:7" })])
  await query("update jobs set first_seen_at = now() - interval '3 days' where source = 'companies'")
  await settleGroupsOf(
    (await query<{ id: string }>("select id from jobs")).map((row) => row.id),
  )

  expect(
    await query("select source, apply_kept from jobs order by source"),
  ).toEqual([
    { source: "companies", apply_kept: true },
    { source: "remotive", apply_kept: false },
  ])
})
