import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import * as provider from "@/lib/ai/provider"
import { loadJob } from "@/app/actions"
import { jobById, jobNote } from "@/lib/jobs/job"
import { rankAround, rankJobs } from "@/lib/jobs/matches"
import { savePostings } from "@/lib/jobs/save"
import { trimJobs } from "@/lib/jobs/trim"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { runPageCheckIfDue } from "@/lib/worker/page-check"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

const vector = `array_fill(0.03::float8, array[768])::vector`

async function storeJob(
  externalId: string,
  extra: { firstSeen?: string; closed?: string; pinned?: boolean } = {},
) {
  const [row] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, first_seen_at,
                       closed_at, pinned_at, rank)
     values ('arbeitnow', $1, 'https://www.arbeitnow.com/jobs/' || $1, 'Frontend Engineer', 'Co',
             jsonb_build_object('description', 'Build the design system.', 'salary', '90k'),
             ${vector}, $2, $3, case when $4 then now() end, 0.42)
     returning id`,
    [
      externalId,
      extra.firstSeen ?? new Date().toISOString(),
      extra.closed ?? null,
      extra.pinned ?? false,
    ],
  )
  return row.id
}

const trimmed = async () =>
  (
    await query<{ external_id: string }>(
      "select external_id from jobs where embedding is null order by external_id",
    )
  ).map((row) => row.external_id)

beforeEach(async () => {
  await query("truncate jobs, feedback, threads, settings, tasks, chunks, documents cascade")
})

test("a job Older or Closed for 90 days with nothing of the user's on it loses its posting and vector", async () => {
  const old = await storeJob("old", { firstSeen: daysAgo(21 + 91) })
  await storeJob("closed-long-ago", { firstSeen: daysAgo(100), closed: daysAgo(91) })
  await storeJob("older-89-days", { firstSeen: daysAgo(21 + 89) })
  await storeJob("closed-recently", { firstSeen: daysAgo(15), closed: daysAgo(10) })
  await storeJob("listed")

  expect(await trimJobs()).toBe(2)
  expect(await trimmed()).toEqual(["closed-long-ago", "old"])
  const [row] = await query<{ source: string; external_id: string; posting: object }>(
    "select source, external_id, posting from jobs where id = $1",
    [old],
  )
  expect(row).toEqual({ source: "arbeitnow", external_id: "old", posting: { salary: "90k" } })
  expect(await trimJobs()).toBe(0)
})

test("a pinned, applied, discussed or rejected job is never trimmed", async () => {
  const long = { firstSeen: daysAgo(400) }
  await storeJob("pinned", { ...long, pinned: true })
  const applied = await storeJob("applied", long)
  const discussed = await storeJob("discussed", long)
  const unfit = await storeJob("unfit", long)
  await query("insert into applications (job_id, stage) values ($1, 'rejected')", [applied])
  await query(
    "insert into threads (kind, subject_id, title) values ('job', $1, 'Frontend at Co')",
    [discussed],
  )
  await query(
    "insert into feedback (subject_kind, subject_id, verdict) values ('job', $1, 'unfit')",
    [unfit],
  )

  expect(await trimJobs()).toBe(0)
})

test("the age limit in Settings decides when a job became Older", async () => {
  await setSetting("jobAgeLimitDays", 60)
  await storeJob("seen-140-days-ago", { firstSeen: daysAgo(140) })
  await storeJob("seen-160-days-ago", { firstSeen: daysAgo(160) })

  await trimJobs()
  expect(await trimmed()).toEqual(["seen-160-days-ago"])
})

test("a source listing a trimmed job again finds its row and keeps it trimmed", async () => {
  const id = await storeJob("again", { firstSeen: daysAgo(200) })
  await trimJobs()

  const saved = await savePostings([
    {
      source: "arbeitnow",
      externalId: "again",
      url: "https://www.arbeitnow.com/jobs/again",
      title: "Frontend Engineer",
      company: "Co",
      location: "",
      remote: true,
      salary: "",
      postedAt: "",
      description: "Build the design system.",
      tags: [],
    },
  ])

  expect(saved).toEqual({ saved: 0, alreadySeen: 1, jobIds: [id] })
  expect(await trimmed()).toEqual(["again"])
  const [{ count }] = await query<{ count: number }>("select count(*)::int as count from jobs")
  expect(count).toBe(1)
})

test("ranking skips a trimmed job and keeps the rank it had", async () => {
  const id = await storeJob("trimmed", { firstSeen: daysAgo(200) })
  const kept = await storeJob("kept")
  await trimJobs()

  await rankJobs()
  await rankAround(kept)
  await rankAround(id)

  const [row] = await query<{ rank: number }>(
    "select rank::float8 as rank from jobs where id = $1",
    [id],
  )
  expect(row.rank).toBeCloseTo(0.42, 5)
})

test("a trimmed job says so where it is shown", async () => {
  const id = await storeJob("trimmed", { firstSeen: daysAgo(200) })
  const kept = await storeJob("kept")
  await trimJobs()

  expect(await jobById(id)).toMatchObject({ trimmed: true, job: { description: "" } })
  expect(await jobById(kept)).toMatchObject({ trimmed: false })
  expect(await loadJob(id)).toMatchObject({
    trimmed: true,
    url: "https://www.arbeitnow.com/jobs/trimmed",
  })
  expect(await jobNote(id)).toContain("This job was trimmed")
  expect(await jobNote(id)).not.toContain("The posting, cut short")
})

test("a skill that needs the posting says a trimmed job was trimmed, and asks no model", async () => {
  const asked = vi
    .spyOn(provider, "modelFor")
    .mockRejectedValue(new Error("No model may be asked."))
  const id = await storeJob("trimmed", { firstSeen: daysAgo(200) })
  await trimJobs()

  for (const [name, input] of [
    ["review_job", { jobId: id }],
    ["build_resume", { jobId: id }],
    ["interview_prep", { jobId: id }],
  ] as const)
    await expect(runSkill(name, input, { unattended: false })).rejects.toThrow(
      "This job was trimmed",
    )
  expect(asked).not.toHaveBeenCalled()
})

test("the daily page check trims", async () => {
  await storeJob("old", { firstSeen: daysAgo(200) })

  expect(await runPageCheckIfDue()).toMatchObject({ trimmed: 1 })
  expect(await trimmed()).toEqual(["old"])
})
