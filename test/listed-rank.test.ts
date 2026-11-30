import { beforeEach, expect, test, vi } from "vitest"

import { moveBack, saveJobAgeLimit } from "@/app/actions"
import * as provider from "@/lib/ai/provider"
import { setStage } from "@/lib/applications"
import { query } from "@/lib/db/client"
import { pinJob } from "@/lib/jobs/job"
import { rankJobs } from "@/lib/jobs/matches"
import { staleReviews } from "@/lib/jobs/review"
import { runSkill } from "@/lib/skills"

vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const frozen = 0.5

async function storeJob(
  externalId: string,
  extra: { firstSeen?: string; closed?: boolean; pinned?: boolean } = {},
) {
  const [row] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, first_seen_at,
                       closed_at, pinned_at, rank)
     values ('arbeitnow', $1, 'https://www.arbeitnow.com/jobs/' || $1, 'Frontend Engineer', 'Co',
             '{"description": "Build the design system."}',
             array_fill(0.03::float8, array[768])::vector, $2, case when $3 then now() end,
             case when $4 then now() end, $5)
     returning id`,
    [
      externalId,
      extra.firstSeen ?? new Date().toISOString(),
      extra.closed ?? false,
      extra.pinned ?? false,
      frozen,
    ],
  )
  return row.id
}

const reject = (jobId: string) =>
  query("insert into feedback (subject_kind, subject_id, verdict) values ('job', $1, 'unfit')", [
    jobId,
  ])

const rankOf = async (jobId: string) =>
  (await query<{ rank: number }>("select rank::float8 as rank from jobs where id = $1", [jobId]))[0]
    .rank

const ranked = async (jobId: string) => (await rankOf(jobId)) !== frozen

beforeEach(async () => {
  vi.spyOn(provider, "modelFor").mockRejectedValue(new Error("No model may be asked."))
  await query("truncate jobs, feedback, settings, searches, tasks, chunks, documents cascade")
})

test("ranking every job ranks only the listed shelf, and the rest keep the rank they had", async () => {
  const listed = await storeJob("listed")
  const older = await storeJob("older", { firstSeen: daysAgo(30) })
  const closed = await storeJob("closed", { closed: true })
  const unfit = await storeJob("unfit")
  await reject(unfit)
  const pinnedOld = await storeJob("pinned-old", { firstSeen: daysAgo(30), pinned: true })
  const appliedOld = await storeJob("applied-old", { firstSeen: daysAgo(30) })
  await query("insert into applications (job_id, stage) values ($1, 'applied')", [appliedOld])

  await rankJobs()

  expect(await ranked(listed)).toBe(true)
  expect(await ranked(pinnedOld)).toBe(true)
  expect(await ranked(appliedOld)).toBe(true)
  expect(await ranked(older)).toBe(false)
  expect(await ranked(closed)).toBe(false)
  expect(await ranked(unfit)).toBe(false)

  await rankJobs([older, closed, unfit])
  expect(await ranked(older)).toBe(false)
})

test("a job is ranked again when it comes back to the listed shelf", async () => {
  const pinned = await storeJob("pinned", { firstSeen: daysAgo(30) })
  await pinJob(pinned, true)
  expect(await ranked(pinned)).toBe(true)

  const applied = await storeJob("applied", { firstSeen: daysAgo(30) })
  await setStage(applied, "applied")
  expect(await ranked(applied)).toBe(true)

  const movedBack = await storeJob("moved-back")
  await reject(movedBack)
  await moveBack(movedBack)
  expect(await ranked(movedBack)).toBe(true)

  const aged = await storeJob("aged", { firstSeen: daysAgo(30) })
  const form = new FormData()
  form.set("jobAgeLimitDays", "60")
  expect(await saveJobAgeLimit({}, form)).toEqual({ saved: true })
  expect(await ranked(aged)).toBe(true)
})

test("the daily run ranks every listed job, so one that came back another way is ranked within a day", async () => {
  const reopened = await storeJob("reopened")

  await runSkill("daily_search", {}, { unattended: true })

  expect(await ranked(reopened)).toBe(true)
})

test("stale reviews to run again are taken from the listed shelf only", async () => {
  const listed = await storeJob("listed")
  const older = await storeJob("older", { firstSeen: daysAgo(30) })
  await query("update jobs set review = '{}', review_stale = true")
  await query("update jobs set rank = 0.9 where id = $1", [older])

  expect(await staleReviews(5)).toEqual([listed])
})
