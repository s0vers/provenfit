import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { findSearch, setSearchDaily } from "@/lib/jobs/searches"
import { runSkill } from "@/lib/skills"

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
  await query("truncate searches, jobs, settings cascade")
})

test("a feed read whole closes a job it no longer lists, and keeps one it lists under another title", async () => {
  answerFeeds({
    remotive: [remotiveJob(1, "Frontend Engineer"), remotiveJob(2, "Product Designer")],
  })
  await find("Frontend", ["Frontend Engineer"])
  await find("Design", ["Product Designer"])

  answerFeeds({ remotive: [remotiveJob(2, "Product Designer"), remotiveJob(3, "Data Analyst")] })
  await find("Frontend")

  expect(await closedJobs()).toEqual(["1"])
})

test.each([
  ["fails", new Error("HTTP 503")],
  ["lists nothing", []],
])("a feed read that %s closes nothing", async (_, answer) => {
  answerFeeds({ remotive: [remotiveJob(1, "Frontend Engineer")] })
  await find("Frontend", ["Frontend Engineer"])

  answerFeeds({ remotive: answer })
  await find("Frontend")

  expect(await closedJobs()).toEqual([])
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

  expect(await closedJobs()).toEqual([])
})
