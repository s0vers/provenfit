import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { checkFeedPages } from "@/lib/jobs/feed-pages"
import { findSearch, setSearchDaily } from "@/lib/jobs/searches"
import { runSkill } from "@/lib/skills"
import * as page from "@/lib/web/page"
import * as robots from "@/lib/web/robots"
import { runPageCheckIfDue } from "@/lib/worker/page-check"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const description = `<p>${"Build our design system and own the components every team ships. ".repeat(6)}</p>`

const remotiveJob = (id: number, title: string) => ({
  id,
  url: `https://remotive.com/jobs/${id}`,
  title,
  company_name: "Quillstack",
  publication_date: "2026-11-01T09:00:00",
  candidate_required_location: "Worldwide",
  description,
})

const remoteOkJob = (id: string, position: string) => ({
  id,
  date: "2026-11-03T00:00:00+00:00",
  company: "Ottervale",
  position,
  description,
  location: "",
  url: `https://remoteok.com/jobs/${id}`,
})

function answerFeeds(feeds: { remotive?: object[] | Error; remoteok?: Record<string, object[]> }) {
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (url.startsWith("https://remotive.com")) {
      if (feeds.remotive instanceof Error) throw feeds.remotive
      return { jobs: feeds.remotive ?? [] } as never
    }
    if (url.startsWith("https://remoteok.com")) {
      const tag = new URL(url).searchParams.get("tag") ?? ""
      return [{ legal: "terms" }, ...(feeds.remoteok?.[tag] ?? [])] as never
    }
    throw new Error("HTTP 503")
  })
}

const context = { unattended: false }
const find = (search: string, titles?: string[]) =>
  runSkill("find_jobs", { search, ...(titles && { titles }) }, context)

const closedJobs = async () =>
  (
    await query<{ external_id: string }>(
      "select external_id from jobs where closed_at is not null order by external_id",
    )
  ).map((row) => row.external_id)

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(provider, "modelFor").mockRejectedValue(new Error("No model may be asked."))
  vi.spyOn(robots, "siteRules").mockResolvedValue(robots.parseRobots(""))
  await query("truncate searches, jobs, settings, tasks cascade")
})

test("a Remotive read closes nothing it does not list, since its feed shows only fifteen jobs", async () => {
  answerFeeds({
    remotive: [remotiveJob(1, "Frontend Engineer"), remotiveJob(2, "Product Designer")],
  })
  await find("Frontend", ["Frontend Engineer"])
  await find("Design", ["Product Designer"])

  answerFeeds({ remotive: [remotiveJob(2, "Product Designer"), remotiveJob(3, "Data Analyst")] })
  await find("Frontend")
  answerFeeds({ remotive: new Error("HTTP 503") })
  await find("Frontend")

  expect(await closedJobs()).toEqual([])
})

test("a Remotive job closes when its own page answers that it is gone", async () => {
  await storeJob("remotive", "2091158", {
    url: "https://remotive.com/remote-jobs/software-development/ai-coding-tasks-2091158",
  })
  await storeJob("remotive", "2091165", {
    url: "https://remotive.com/remote-jobs/software-development/full-stack-developer-2091165",
  })
  answerStatuses({ "ai-coding-tasks-2091158": 404, "full-stack-developer-2091165": 200 })

  await checkFeedPages()

  expect(await closedJobs()).toEqual(["2091158"])
})

test("a paused search does not close its feed jobs when the daily run reads the feeds", async () => {
  answerFeeds({
    remotive: [remotiveJob(1, "Frontend Engineer"), remotiveJob(2, "Product Designer")],
    remoteok: {
      frontend: [remoteOkJob("41", "Frontend Engineer")],
      product: [remoteOkJob("42", "Product Designer")],
    },
  })
  await find("Frontend", ["Frontend Engineer"])
  await find("Design", ["Product Designer"])
  await setSearchDaily((await findSearch("Design"))!.id, false)

  answerFeeds({
    remotive: [remotiveJob(1, "Frontend Engineer"), remotiveJob(2, "Product Designer")],
    remoteok: { frontend: [remoteOkJob("41", "Frontend Engineer")] },
  })
  await runSkill("daily_search", {}, { unattended: true })

  expect(await closedJobs()).toEqual([])
})

test("a closed feed job seen again is open again", async () => {
  answerFeeds({
    remotive: [remotiveJob(1, "Frontend Engineer"), remotiveJob(2, "Product Designer")],
    remoteok: { frontend: [remoteOkJob("41", "Frontend Engineer")] },
  })
  await find("Frontend", ["Frontend Engineer"])
  await find("Design", ["Product Designer"])
  await query("update jobs set closed_at = now()")

  await find("Frontend")
  await find("Design")

  expect(await closedJobs()).toEqual([])
})

const vector = `array_fill(0, array[768])::vector`

async function storeJob(
  source: string,
  externalId: string,
  extra: { firstSeen?: string; pinned?: boolean; url?: string } = {},
) {
  await query(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, first_seen_at, pinned_at)
     values ($1, $2, $3, 'Frontend Engineer', 'Co', '{}', ${vector}, $4, case when $5 then now() end)`,
    [
      source,
      externalId,
      extra.url ?? `https://www.arbeitnow.com/jobs/companies/co/${externalId}`,
      extra.firstSeen ?? new Date().toISOString(),
      extra.pinned ?? false,
    ],
  )
}

const longAgo = new Date(Date.now() - 60 * 86_400_000).toISOString()

function answerStatuses(statuses: Record<string, number>) {
  return vi.spyOn(page, "pageStatus").mockImplementation(async (url: URL) => {
    const status = statuses[url.pathname.split("/").pop()!]
    if (status === undefined) throw new Error(`No page for ${url.href}`)
    return status
  })
}

test("a feed job closes only when its page answers that it is gone", async () => {
  for (const [id, status] of Object.entries({ "410": 410, "404": 404, "200": 200, "403": 403 }))
    await storeJob("arbeitnow", `job-${status}`, {
      url: `https://www.arbeitnow.com/jobs/companies/co/${id}`,
    })
  await storeJob("arbeitnow", "moved", { url: "https://www.arbeitnow.com/jobs/companies/co/301" })
  await storeJob("arbeitnow", "timeout", {
    url: "https://www.arbeitnow.com/jobs/companies/co/late",
  })
  answerStatuses({ "410": 410, "404": 404, "200": 200, "403": 403, "301": 301 })

  const summary = await checkFeedPages()

  expect(await closedJobs()).toEqual(["job-404", "job-410"])
  expect(summary).toEqual({ checked: 5, closed: 2, failed: 1 })
})

test("Remote OK jobs are checked at their bare id, and only the feeds that can be read are checked", async () => {
  await storeJob("remoteok", "1130000", {
    url: "https://remoteOK.com/remote-jobs/remote-designer-1130000",
  })
  await storeJob("remoteok", "1137805", { firstSeen: longAgo, pinned: true })
  await storeJob("remoteok", "1137806", { firstSeen: longAgo })
  await storeJob("jobicy", "31", { url: "https://jobicy.com/jobs/31" })
  await storeJob("himalayas", "7", { url: "https://himalayas.app/jobs/7" })
  const asked = answerStatuses({ "1130000": 404, "1137805": 301 })

  await checkFeedPages()

  expect(await closedJobs()).toEqual(["1130000"])
  expect(asked.mock.calls.map(([url]) => url.href).sort()).toEqual([
    "https://remoteok.com/remote-jobs/1130000",
    "https://remoteok.com/remote-jobs/1137805",
  ])
})

test("a page robots.txt forbids is never asked for", async () => {
  await storeJob("arbeitnow", "forbidden", {
    url: "https://www.arbeitnow.com/jobs/companies/co/410",
  })
  vi.spyOn(robots, "siteRules").mockResolvedValue(robots.parseRobots("User-agent: *\nDisallow: /"))
  const asked = answerStatuses({ "410": 410 })

  await checkFeedPages()

  expect(asked).not.toHaveBeenCalled()
  expect(await closedJobs()).toEqual([])
})

test("the page check runs once a day, however often the worker restarts", async () => {
  await storeJob("arbeitnow", "gone", { url: "https://www.arbeitnow.com/jobs/companies/co/410" })
  const asked = answerStatuses({ "410": 410 })

  expect(await runPageCheckIfDue()).toEqual({ checked: 1, closed: 1, failed: 0, trimmed: 0 })
  expect(await runPageCheckIfDue()).toBeNull()
  expect(asked).toHaveBeenCalledTimes(1)

  await query("update tasks set created_at = now() - interval '25 hours' where kind = 'page_check'")
  expect(await runPageCheckIfDue()).toEqual({ checked: 0, closed: 0, failed: 0, trimmed: 0 })
})
