import { beforeEach, expect, test } from "vitest"

import { isNewSince } from "@/components/results/job-path"
import { query } from "@/lib/db/client"
import { pinJob } from "@/lib/jobs/job"
import {
  jobsSeenAt,
  listJobs,
  markJobsSeen,
  type JobCursor,
  type JobFilters,
  type JobListRow,
} from "@/lib/jobs/list"
import { topMatches } from "@/lib/jobs/matches"
import { deleteSearch } from "@/lib/jobs/searches"
import { rejectJob, withdrawRejection } from "@/lib/learning/feedback"
import { setSetting } from "@/lib/settings"

const vector = "array_fill(0.03::float8, array[768])::vector"
const frontend = "11111111-1111-4111-8111-111111111111"
const react = "11111111-1111-4111-8111-111111111112"

async function everyPage(filters: Partial<JobFilters>, limit = 50) {
  const wanted: JobFilters = { shelf: "listed", sort: "rank", ...filters }
  const rows: JobListRow[] = []
  let after: JobCursor | null = null
  for (let page = 0; page < 500; page++) {
    const found: { rows: JobListRow[]; next: JobCursor | null } = await listJobs(
      wanted,
      after,
      limit,
    )
    rows.push(...found.rows)
    if (!found.next) return rows
    after = found.next
  }
  throw new Error("the list never ended")
}

const titles = async (filters: Partial<JobFilters>) =>
  (await everyPage(filters)).map((row) => row.title).sort()

beforeEach(async () => {
  await query("truncate searches, jobs, settings, feedback, boards cascade")
  await query(
    `insert into searches (id, name, criteria) values
       ($1, 'Frontend', '{"titles":["a"],"sources":["remotive"]}'),
       ($2, 'React', '{"titles":["a"],"sources":["remotive"]}')`,
    [frontend, react],
  )
})

async function job(
  title: string,
  extra: {
    source?: string
    externalId?: string
    rank?: number
    posting?: object
    firstSeen?: string
    posted?: string
    closed?: boolean
    pinned?: boolean
    review?: object
  } = {},
) {
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, rank, first_seen_at,
                       posted_at, closed_at, pinned_at, review)
     values ($1, $2, 'https://x', $3, 'Co', $4, ${vector}, $5, $6, $7,
             case when $8 then now() end, case when $9 then now() end, $10)
     returning id`,
    [
      extra.source ?? "remotive",
      extra.externalId ?? title,
      title,
      JSON.stringify(extra.posting ?? {}),
      extra.rank ?? 0.5,
      extra.firstSeen ?? new Date().toISOString(),
      extra.posted ?? extra.firstSeen ?? new Date().toISOString(),
      extra.closed ?? false,
      extra.pinned ?? false,
      extra.review ? JSON.stringify(extra.review) : null,
    ],
  )
  return id
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const review = (...statuses: string[]) => ({
  summary: "",
  requirements: statuses.map((status) => ({ text: status, status })),
})

test("paging over five thousand jobs shows each once and skips none, in both orders", async () => {
  await query(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, rank, posted_at)
     select 'remotive', n::text, 'https://x', 'Job ' || n, 'Co', '{}', ${vector},
            (n % 7) / 10.0, '2026-11-01'::timestamptz + (n % 5) * interval '1 microsecond'
     from generate_series(1, 5000) n`,
  )

  for (const sort of ["rank", "date"] as const) {
    const rows = await everyPage({ sort }, 50)
    expect(rows).toHaveLength(5000)
    expect(new Set(rows.map((row) => row.jobId)).size).toBe(5000)
    for (let index = 1; index < rows.length; index++) {
      const [before, after] = [rows[index - 1], rows[index]]
      const key = (row: JobListRow) => (sort === "rank" ? row.rank : Date.parse(row.postedAt))
      expect(key(before)).toBeGreaterThanOrEqual(key(after))
    }
  }
}, 120_000)

test("each filter returns only the jobs it names", async () => {
  const found = await job("Found by Frontend")
  const both = await job("Found by both")
  await job("Found by none")
  await query("insert into matches (search_id, job_id) values ($1, $2), ($1, $3), ($4, $3)", [
    frontend,
    found,
    both,
    react,
  ])
  const applied = await job("Applied")
  await query("insert into applications (job_id, stage) values ($1, 'applied')", [applied])
  await job("All proven", { review: review("proven", "proven") })
  await job("One open", { review: review("proven", "open") })
  await job("One missing", { review: review("proven", "missing") })
  await job("Added", { source: "pasted" })
  await query("insert into boards (system, slug, name) values ('greenhouse', 'stripe', 'Stripe')")
  await job("On Stripe", { source: "companies", externalId: "greenhouse:stripe:1" })
  await job("On Stripe2", { source: "companies", externalId: "greenhouse:stripe2:1" })
  await job("Remote", { posting: { remote: true, salary: "" } })
  await job("Paid", { posting: { remote: false, salary: "USD 100k" } })
  await job("Posted long ago", { posted: daysAgo(20) })

  expect(await titles({ searchId: frontend })).toEqual(["Found by Frontend", "Found by both"])
  expect(await titles({ searchId: react })).toEqual(["Found by both"])
  expect(await titles({ stage: "applied" })).toEqual(["Applied"])
  expect(await titles({ stage: "none" })).not.toContain("Applied")
  expect(await titles({ proof: "all_proven" })).toEqual(["All proven"])
  expect(await titles({ proof: "some_open" })).toEqual(["One missing", "One open"])
  expect(await titles({ proof: "not_reviewed" })).not.toContain("All proven")
  expect(await titles({ source: "pasted" })).toEqual(["Added"])
  expect(await titles({ source: "board:greenhouse:stripe" })).toEqual(["On Stripe"])
  expect(await titles({ remote: true })).toEqual(["Remote"])
  expect(await titles({ salaryStated: true })).toEqual(["Paid"])
  expect(await titles({ postedWithinDays: 14 })).not.toContain("Posted long ago")
  expect(await titles({ postedWithinDays: 30 })).toContain("Posted long ago")

  const [stripe] = await everyPage({ source: "board:greenhouse:stripe" })
  expect(stripe.sourceLabel).toBe("Stripe (Greenhouse)")
  const [added] = await everyPage({ source: "pasted" })
  expect(added.sourceLabel).toBe("Added by you")
  const [both_] = await everyPage({ searchId: react })
  expect(both_.searches).toEqual(["Frontend", "React"])
})

test("each job sits on one shelf: not a fit, then pinned or applied, then closed, then older", async () => {
  await job("New")
  await job("Old", { firstSeen: daysAgo(30) })
  await job("Long open", { posted: daysAgo(90) })
  await job("Old and pinned", { firstSeen: daysAgo(30), pinned: true })
  const appliedOld = await job("Old and applied", { firstSeen: daysAgo(30) })
  const rejectedOld = await job("Old and rejected", { firstSeen: daysAgo(30) })
  await query("insert into applications (job_id, stage) values ($1, 'applied'), ($2, 'rejected')", [
    appliedOld,
    rejectedOld,
  ])
  await job("Closed", { closed: true })
  await job("Closed and pinned", { closed: true, pinned: true })
  const unfit = await job("Pinned but not a fit", { pinned: true })
  await query(
    "insert into feedback (subject_kind, subject_id, verdict) values ('job', $1, 'unfit')",
    [unfit],
  )

  expect(await titles({})).toEqual([
    "Closed and pinned",
    "Long open",
    "New",
    "Old and applied",
    "Old and pinned",
  ])
  expect(await titles({ shelf: "older" })).toEqual(["Old", "Old and rejected"])
  expect(await titles({ shelf: "closed" })).toEqual(["Closed"])
  expect(await titles({ shelf: "unfit" })).toEqual(["Pinned but not a fit"])
  const [closedPinned] = await everyPage({ source: undefined, sort: "date" }).then((rows) =>
    rows.filter((row) => row.title === "Closed and pinned"),
  )
  expect(closedPinned).toMatchObject({ closed: true, pinned: true, shelf: "listed" })

  await setSetting("jobAgeLimitDays", 45)
  expect(await titles({})).toContain("Old")
  expect(await titles({ shelf: "older" })).toEqual([])
})

test("Today shows a search's listed, open jobs only", async () => {
  const fresh = await job("Fresh", { rank: 0.5 })
  const old = await job("Old", { rank: 0.9, firstSeen: daysAgo(30) })
  const closed = await job("Closed", { rank: 0.8, closed: true })
  for (const id of [fresh, old, closed])
    await query("insert into matches (search_id, job_id) values ($1, $2)", [frontend, id])

  expect((await topMatches(frontend, 5)).map((match) => match.title)).toEqual(["Fresh"])
})

test("deleting a search keeps its jobs on the Jobs page, and a job with no search matches no search", async () => {
  const id = await job("Kept")
  await query("insert into matches (search_id, job_id) values ($1, $2)", [frontend, id])

  await deleteSearch(frontend)

  const [kept] = await everyPage({})
  expect(kept).toMatchObject({ title: "Kept", searches: [] })
  expect(await titles({ searchId: react })).toEqual([])
})

test("Move back takes a job off the Not a fit shelf, and a pinned job stays listed when old", async () => {
  const id = await job("Turned down")
  await rejectJob(id, null)
  expect(await titles({ shelf: "unfit" })).toEqual(["Turned down"])

  await withdrawRejection(id)
  expect(await titles({})).toEqual(["Turned down"])

  await query("update jobs set first_seen_at = now() - interval '60 days'")
  expect(await titles({})).toEqual([])
  await pinJob(id, true)
  expect(await titles({})).toEqual(["Turned down"])
})

async function openJobsPage() {
  const seenAt = await jobsSeenAt()
  const loadedAt = new Date().toISOString()
  const rows = await everyPage({}, 1)
  await markJobsSeen(loadedAt)
  return rows.filter((row) => isNewSince(row.firstSeenAt, seenAt)).map((row) => row.title)
}

const aMoment = () => new Promise((done) => setTimeout(done, 5))

test("a job first seen since the Jobs page was last opened is New on the next load only, on every page", async () => {
  await job("Found before the first visit", { firstSeen: daysAgo(1) })
  expect(await openJobsPage()).toEqual([])

  await aMoment()
  await job("Found since", { rank: 0.9 })
  await job("Also found since", { rank: 0.1 })
  expect((await openJobsPage()).sort()).toEqual(["Also found since", "Found since"])
  expect(await openJobsPage()).toEqual([])
})

test("a load that started earlier never moves the time the jobs were seen back", async () => {
  const earlier = daysAgo(1)
  await markJobsSeen(new Date().toISOString())
  const seen = await jobsSeenAt()
  await markJobsSeen(earlier)
  expect(await jobsSeenAt()).toBe(seen)
})

test("a time from the future is stored as now, so jobs found later are still New", async () => {
  await markJobsSeen(new Date(Date.now() + 86_400_000).toISOString())
  expect(Date.parse((await jobsSeenAt())!)).toBeLessThanOrEqual(Date.now())
})
