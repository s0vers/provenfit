import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { judgeJobs, keepJob } from "@/lib/jobs/apply"
import { listJobs } from "@/lib/jobs/list"
import { bestUnreviewed } from "@/lib/jobs/matches"
import type { Posting } from "@/lib/jobs/posting"
import { savePostings } from "@/lib/jobs/save"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { callTool } from "@/lib/tools"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const description = "Build our design system and own the components every team ships. ".repeat(6)

const posting = (externalId: string, location: string, remote = true): Posting => ({
  source: "jobicy",
  externalId,
  title: `Frontend Engineer ${externalId}`,
  company: `Company ${externalId}`,
  location,
  remote,
  salary: "",
  postedAt: "",
  description,
  url: `https://jobicy.example/${externalId}`,
  tags: [],
})

const dhaka = {
  city: "Dhaka",
  country: "Bangladesh",
  remoteAnywhere: true,
  remoteRegions: ["Asia", "APAC"],
  onsiteHome: true,
  abroadWithSponsorship: true,
}

const shelf = async (name: "listed" | "elsewhere") =>
  (await listJobs({ shelf: name, sort: "rank" }, null, 50)).rows.map((row) => ({
    title: row.title,
    canApply: row.canApply,
    applyReason: row.applyReason,
  }))

beforeEach(async () => {
  await query("truncate searches, jobs, settings cascade")
})

test("with no place set nothing is judged, and every job stays listed", async () => {
  await savePostings([posting("us", "United States"), posting("bd", "Bangladesh")])
  expect((await shelf("listed")).map((row) => row.canApply)).toEqual([null, null])
  expect(await shelf("elsewhere")).toEqual([])
})

test("a job the user can't apply to moves to its own shelf with its reason, and one that doesn't say stays marked", async () => {
  await setSetting("workPlace", dhaka)
  await savePostings([
    posting("us", "United States"),
    posting("bd", "Bangladesh"),
    posting("plain", "Remote"),
  ])

  expect(await shelf("elsewhere")).toEqual([
    {
      title: "Frontend Engineer us",
      canApply: "cannot",
      applyReason: "Remote, United States only",
    },
  ])
  expect(
    (await shelf("listed"))
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((row) => row.canApply),
  ).toEqual(["can", "unclear"])
})

test("changing where the user can work judges every job again, and a job moved back stays listed", async () => {
  await savePostings([posting("us", "United States"), posting("de", "Germany")])
  await setSetting("workPlace", dhaka)
  await judgeJobs()
  expect((await shelf("elsewhere")).map((row) => row.title).sort()).toEqual([
    "Frontend Engineer de",
    "Frontend Engineer us",
  ])

  const [{ id }] = await query<{ id: string }>("select id from jobs where external_id = 'us'")
  await keepJob(id)
  await setSetting("workPlace", { ...dhaka, remoteRegions: [] })
  await judgeJobs()
  expect((await shelf("elsewhere")).map((row) => row.title)).toEqual(["Frontend Engineer de"])
  expect((await shelf("listed")).map((row) => row.title)).toEqual(["Frontend Engineer us"])
})

test("the daily run's reviews never take a job the user can't apply to", async () => {
  await setSetting("workPlace", dhaka)
  const [{ id: search }] = await query<{ id: string }>(
    `insert into searches (name, criteria) values ('Frontend', '{"titles":["Frontend Engineer"]}') returning id`,
  )
  const { jobIds } = await savePostings([
    posting("us", "United States"),
    posting("bd", "Bangladesh"),
  ])
  for (const jobId of jobIds)
    await query("insert into matches (search_id, job_id) values ($1, $2)", [search, jobId])

  const picked = await bestUnreviewed(search, 5)

  expect(
    (
      await query<{ external_id: string }>("select external_id from jobs where id = any($1)", [
        picked,
      ])
    ).map((row) => row.external_id),
  ).toEqual(["bd"])
})

test("saving where the user can work from a chat judges every job at once", async () => {
  await savePostings([posting("us", "United States"), posting("bd", "Bangladesh")])

  expect(await callTool("save_settings", { workPlace: dhaka })).toEqual({ saved: ["workPlace"] })

  expect((await shelf("elsewhere")).map((row) => row.title)).toEqual(["Frontend Engineer us"])
})

test("a search sends the user's place to every source that takes one", async () => {
  await setSetting("workPlace", dhaka)
  const asked: string[] = []
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    asked.push(url)
    return { jobs: [] } as never
  })

  await runSkill(
    "find_jobs",
    { search: "Frontend", titles: ["Frontend Engineer"] },
    { unattended: false },
  )

  expect(asked.find((url) => url.includes("himalayas.app"))).toContain("country=Bangladesh")
  const jobicy = asked.filter((url) => url.includes("jobicy.com"))
  expect(jobicy.some((url) => url.includes("geo=apac"))).toBe(true)
  expect(jobicy.some((url) => url.includes("geo=anywhere"))).toBe(true)
  vi.restoreAllMocks()
})

test("a role can be applied to when any of its sources can, and moving back keeps the role's owner", async () => {
  await setSetting("workPlace", dhaka)
  await savePostings([posting("us", "United States"), posting("anywhere", "Worldwide")])
  await query("update jobs set group_key = 'one role'")
  const [owner] = await query<{ id: string }>(
    "select id from jobs where external_id = 'us'",
  )
  await query("update jobs set first_seen_at = now() - interval '1 day' where id = $1", [owner.id])

  expect(await shelf("elsewhere")).toEqual([])
  expect((await shelf("listed")).map((row) => row.canApply)).toEqual(["can"])

  await query("update jobs set can_apply = 'cannot', apply_reason = 'Remote, United States only'")
  expect((await shelf("elsewhere")).map((row) => row.title)).toEqual(["Frontend Engineer us"])
  const [other] = await query<{ id: string }>(
    "select id from jobs where external_id = 'anywhere'",
  )
  await keepJob(other.id)
  expect(
    (await query("select external_id, apply_kept from jobs order by external_id")).map(
      (row) => row,
    ),
  ).toEqual([
    { external_id: "anywhere", apply_kept: false },
    { external_id: "us", apply_kept: true },
  ])
  expect(await shelf("elsewhere")).toEqual([])
})
