import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { deleteSearch, findSearch, searchTotals, setSearchDaily } from "@/lib/jobs/searches"
import { ingest } from "@/lib/knowledge/ingest"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { messagesIn } from "@/lib/threads"
import { callTool } from "@/lib/tools"
import { isDue, runDailyIfDue } from "@/lib/worker/daily"

vi.mock("@/lib/knowledge/embed", () => {
  const dimensions = 768
  const position = (word: string) =>
    [...word].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % dimensions, 7)
  const embed = async (texts: string[]) =>
    texts.map((text) => {
      const vector = new Array<number>(dimensions).fill(0)
      for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) vector[position(word)] += 1
      const length = Math.hypot(...vector) || 1
      return vector.map((value) => value / length)
    })
  return { dimensions, embed }
})

const requirements = { requirements: [{ text: "React", must: true }] }
const verdicts = {
  summary: "Proven.",
  verdicts: [{ requirement: 1, status: "proven", evidence: ["F1"], reason: "Builds React." }],
}

/** A model that answers every review the same way, however many are asked for. */
function answerReviews() {
  let call = 0
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        { type: "text" as const, text: JSON.stringify(call++ % 2 ? verdicts : requirements) },
      ],
      finishReason: { unified: "stop" as const, raw: undefined },
      // Priced so that one review costs about a cent on the smart tier.
      usage: {
        inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 300, text: 300, reasoning: 0 },
      },
      warnings: [],
    }),
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  return model
}

const job = (id: number, company: string) => ({
  id,
  url: `https://remotive.com/jobs/${id}`,
  title: "Frontend Engineer",
  company_name: company,
  publication_date: "2026-11-01T09:00:00",
  candidate_required_location: "Worldwide",
  description: `Build React interfaces at ${company}.`,
})

/** ntfy as a recorder: what was posted, and to where. */
function recordPushes() {
  const pushes: { url: string; title: string | null; click: string | null; body: string }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    pushes.push({
      url: String(input),
      title: new Headers(init?.headers).get("Title"),
      click: new Headers(init?.headers).get("Click"),
      body: String(init?.body),
    })
    return new Response("{}")
  })
  return pushes
}

/** The chats the daily runs made, oldest first, each with its title and what it holds. */
async function reportChats() {
  const chats = await query<{ id: string; title: string }>(
    "select id, title from threads where kind = 'report' order by created_at",
  )
  return Promise.all(chats.map(async (chat) => ({ ...chat, messages: await messagesIn(chat.id) })))
}

/** The report of the only daily run, from the one chat it made. */
async function onlyReport() {
  const [chat, ...more] = await reportChats()
  expect(more).toEqual([])
  const [message] = chat.messages
  if (message.result?.kind !== "daily_search") throw new Error("no report")
  return message.result
}

// Half past eight this morning, UTC. A run is recorded at the real time, and "already ran today" compares the
// two dates, so a fixed date here passed only on the day it was written.
const morning = new Date(`${new Date().toISOString().slice(0, 10)}T08:30:00Z`)

beforeEach(async () => {
  vi.restoreAllMocks()
  await query(
    "truncate searches, jobs, documents, feedback, questions, threads, tasks, settings, model_calls cascade",
  )
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Builds React interfaces"],
  })
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return { jobs: [1, 2, 3, 4, 5].map((id) => job(id, `Company ${id}`)) } as never
  })
  await runSkill(
    "find_jobs",
    { search: "Frontend", titles: ["Frontend Engineer"] },
    {
      unattended: false,
    },
  )
})

test("the daily run is due once a day, after seven in the morning where the user is", () => {
  const at = (iso: string) => new Date(iso)
  expect(isDue(at("2026-11-12T06:59:00Z"), "UTC", null)).toBe(false)
  expect(isDue(at("2026-11-12T07:00:00Z"), "UTC", null)).toBe(true)
  expect(isDue(at("2026-11-12T23:00:00Z"), "UTC", at("2026-11-12T07:00:00Z"))).toBe(false)
  expect(isDue(at("2026-11-13T07:00:00Z"), "UTC", at("2026-11-12T07:00:00Z"))).toBe(true)
  // 02:00 UTC is 08:00 in Dhaka, and a run late on the 11th in UTC was already the 12th there.
  expect(isDue(at("2026-11-12T02:00:00Z"), "Asia/Dhaka", null)).toBe(true)
  expect(isDue(at("2026-11-12T02:00:00Z"), "Asia/Dhaka", at("2026-11-11T20:00:00Z"))).toBe(false)
})

test("without a budget the daily run still finds and ranks, reviews nothing, and says why", async () => {
  const model = answerReviews()

  expect(await runDailyIfDue(morning)).toBe(true)

  expect(model.doGenerateCalls).toHaveLength(0)
  const [task] = await query("select kind, state, error, progress from tasks")
  expect(task).toEqual({
    kind: "daily_search",
    state: "done",
    error: null,
    progress: {
      kind: "daily_search",
      searches: [{ name: "Frontend", found: 5, fresh: 0, reviewed: [] }],
      stopped: "No daily budget is set.",
    },
  })
  // Nothing new and nothing reviewed is not worth a chat of its own.
  expect(await reportChats()).toEqual([])
  // It has run today, so the next check a minute later does nothing.
  expect(await runDailyIfDue(new Date(morning.getTime() + 60_000))).toBe(false)
})

test("with a budget it reviews the best three, and each review is recorded as unattended under the task", async () => {
  await setSetting("dailyBudgetUsd", 5)
  answerReviews()

  await runDailyIfDue(morning)

  const report = await onlyReport()
  expect(report.stopped).toBeNull()
  expect(report.searches[0].reviewed).toHaveLength(3)
  expect(report.searches[0].reviewed[0].proof).toEqual(["proven"])
  // Each reviewed job is named, so its row in the report opens in place.
  const jobs = await query<{ id: string }>("select id from jobs where review is not null")
  expect(report.searches[0].reviewed.map((one) => one.jobId).sort()).toEqual(
    jobs.map((job) => job.id).sort(),
  )
  const [calls] = await query<{ calls: number; unattended: boolean; tasks: number }>(
    `select count(*)::int as calls, bool_and(unattended) as unattended,
            count(distinct task_id)::int as tasks from model_calls`,
  )
  expect(calls).toEqual({ calls: 6, unattended: true, tasks: 1 })
  // Unattended work is held to the budget and never waits for the user's Go.
  expect(await query("select 1 from messages where tool ? 'held'")).toEqual([])
})

test("the budget stops the reviews part way, and the run still finishes with its report", async () => {
  // One review costs about a cent here, so this allows the first and stops before the second.
  await setSetting("dailyBudgetUsd", 0.005)
  answerReviews()

  await runDailyIfDue(morning)

  const report = await onlyReport()
  expect(report.searches[0].reviewed).toHaveLength(1)
  expect(report.stopped).toBe("Today's budget is spent.")
  expect((await query("select state from tasks"))[0]).toEqual({ state: "done" })
})

test("a run that fails is recorded as failed and not tried again that day", async () => {
  await setSetting("dailyBudgetUsd", 5)
  vi.spyOn(provider, "modelFor").mockRejectedValue(new Error("The provider is down."))

  expect(await runDailyIfDue(morning)).toBe(true)

  expect((await query("select state, error from tasks"))[0]).toEqual({
    state: "failed",
    error: "The provider is down.",
  })
  expect(await reportChats()).toEqual([])
  expect(await runDailyIfDue(new Date(morning.getTime() + 60_000))).toBe(false)
})

test("a push goes to the ntfy topic the user set, and nowhere when they set none", async () => {
  const pushes = recordPushes()
  const push = { title: "3 new postings – 2 reviewed", message: "Best: Frontend Engineer." }
  expect(await callTool("notify", push)).toEqual({ sent: false })
  expect(pushes).toEqual([])

  await setSetting("pushUrl", "https://ntfy.sh/a-name-nobody-would-guess")
  expect(await callTool("notify", push)).toEqual({ sent: true })
  expect(pushes).toEqual([
    {
      url: "https://ntfy.sh/a-name-nobody-would-guess",
      // A header cannot carry the dash as it is, so the title is sent encoded for ntfy to decode.
      title: `=?UTF-8?B?${Buffer.from(push.title).toString("base64")}?=`,
      click: "http://localhost:7586",
      body: "Best: Frontend Engineer.",
    },
  ])
  await expect(setSetting("pushUrl", "ftp://example.com/topic")).rejects.toThrow()
})

test("new postings from a daily run are announced, with the best reviewed one named", async () => {
  await setSetting("dailyBudgetUsd", 5)
  await setSetting("pushUrl", "https://ntfy.sh/a-name-nobody-would-guess")
  await query("truncate jobs cascade")
  answerReviews()
  const pushes = recordPushes()

  await runDailyIfDue(morning)

  expect(pushes).toHaveLength(1)
  expect(pushes[0].title).toBe("5 new postings, 3 reviewed")
  expect(pushes[0].body).toMatch(/^Best: Frontend Engineer at Company \d, 1 of 1 proven\.$/)
  // Tapping it opens the chat that holds the report.
  const [chat] = await reportChats()
  expect(pushes[0].click).toBe(`http://localhost:7586/chat/${chat.id}`)
})

test("a morning report is a chat of its own, named with the day where the user is", async () => {
  await setSetting("timeZone", "Pacific/Kiritimati")
  await query("truncate jobs cascade")
  answerReviews()

  // 18:00 on the 13th in UTC is 08:00 on the 14th at UTC+14.
  await runDailyIfDue(new Date("2026-11-13T18:00:00Z"))

  const [chat, ...more] = await reportChats()
  expect(more).toEqual([])
  expect(chat.title).toBe("Morning report, 14 Nov")
  expect(chat.messages.map((message) => message.result?.kind)).toEqual(["daily_search"])
  // The run is not linked to the chat, so the chat can be deleted without touching the run's record.
  expect(await query("select thread_id from tasks")).toEqual([{ thread_id: null }])
})

test("deleting a report chat does not make the day's run happen again", async () => {
  await query("truncate jobs cascade")
  answerReviews()
  await runDailyIfDue(morning)
  const [chat] = await reportChats()

  await query("delete from threads where id = $1", [chat.id])

  expect(await runDailyIfDue(new Date(morning.getTime() + 60_000))).toBe(false)
  expect(await reportChats()).toEqual([])
})

test("a paused search is left out of the daily run, and still runs when the user asks", async () => {
  const search = (await findSearch("Frontend"))!
  expect(search.daily).toBe(true)
  await setSearchDaily(search.id, false)
  answerReviews()

  const unattended = await runSkill("daily_search", {}, { unattended: true })
  expect(unattended).toMatchObject({ searches: [] })
  const asked = await runSkill("daily_search", {}, { unattended: false })
  expect(asked).toMatchObject({ searches: [{ name: "Frontend", found: 5 }] })
})

test("a search counts what it holds, and deleting it takes its matches but not the postings", async () => {
  const search = (await findSearch("Frontend"))!
  expect((await searchTotals()).get(search.id)).toEqual({ matches: 5, reviewed: 0 })

  await deleteSearch(search.id)

  expect(await findSearch("Frontend")).toBeNull()
  const [counts] = await query(
    "select (select count(*)::int from matches) as matches, (select count(*)::int from jobs) as jobs",
  )
  expect(counts).toEqual({ matches: 0, jobs: 5 })
})
