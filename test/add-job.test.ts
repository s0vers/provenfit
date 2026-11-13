import { readFileSync } from "node:fs"

import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import { addJob, lastAddedJob } from "@/app/actions"
import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import * as page from "@/lib/web/page"
import { watchTask, type TaskEvent } from "@/lib/worker/tasks"

vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const says = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 50, text: 50, reasoning: 0 },
  },
  warnings: [],
})

/** A review's two calls: the requirements read, then the verdicts. */
function reviewing() {
  const model = new MockLanguageModelV4({
    doGenerate: [
      says({ requirements: [{ text: "Platform", must: true }] }),
      says({
        summary: "Checked.",
        verdicts: [{ requirement: 1, status: "open", evidence: [], reason: "No fact." }],
      }),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  return model
}

// A careers page that states its posting as structured data, so reading it asks no model.
const serve = () =>
  vi.spyOn(page, "fetchHtml").mockResolvedValue({
    url: new URL("https://example.com/jobs/1?utm_source=board"),
    html: readFileSync("test/fixtures/graph-page.html", "utf8"),
  })

/** Every event a task reports until it ends. */
const eventsOf = (taskId: string) =>
  new Promise<TaskEvent[]>((done) => {
    const seen: TaskEvent[] = []
    void watchTask(taskId, (event) => {
      seen.push(event)
      if (event.type === "end") done(seen)
    })
  })

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, tasks, model_calls, settings cascade")
  await setSetting("provider", "anthropic")
})

test("a link added on the Jobs page is read, kept as the task's result, and reviewed, with no chat", async () => {
  serve()
  const model = reviewing()

  const { taskId } = await addJob("https://example.com/jobs/1")
  const events = await eventsOf(taskId!)

  const [stored] = await query<{ id: string }>("select id from jobs")
  expect(events).toContainEqual({ type: "result", jobId: stored.id })
  expect(events.at(-1)).toEqual({ type: "end", state: "done" })
  expect(model.doGenerateCalls).toHaveLength(2)
  expect(await query("select count(*)::int as threads from threads")).toEqual([{ threads: 0 }])
  const last = await lastAddedJob()
  expect(last).toMatchObject({ taskId, running: false, error: null, calls: 2 })
  expect(last?.row).toMatchObject({
    jobId: stored.id,
    sourceLabel: "Added by you",
    pinned: true,
    proof: ["open"],
  })
})

test("a link already stored, however it is written, adds nothing and spends nothing", async () => {
  serve()
  reviewing()
  const first = await addJob("https://example.com/jobs/1")
  await eventsOf(first.taskId!)
  const model = reviewing()

  // The page's own address without its tracking, as the user would copy it from the board.
  const again = await addJob("https://example.com/jobs/1?utm_source=newsletter")
  await eventsOf(again.taskId!)

  expect(model.doGenerateCalls).toHaveLength(0)
  expect(await query("select count(*)::int as jobs from jobs")).toEqual([{ jobs: 1 }])
  expect(await lastAddedJob()).toMatchObject({ calls: 0, usd: null })
})

test("a hosted board's posting a search found is known from its link before any page is read", async () => {
  const fetched = serve()
  await query(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('companies', 'lever:lumen:9a', 'https://jobs.lever.co/lumen/9a', 'Front-end Developer', 'Lumen',
             '{"remote":true,"salary":""}', array_fill(0.1::float8, array[768])::vector)`,
  )

  const read = await runSkill(
    "read_posting",
    { link: "https://jobs.lever.co/lumen/9a/apply?lever-source=LinkedIn" },
    { unattended: false },
  )

  expect(read).toMatchObject({
    kind: "read_posting",
    title: "Front-end Developer",
    found: { by: [] },
  })
  expect(fetched).not.toHaveBeenCalled()
  expect(await query("select pinned_at is not null as pinned from jobs")).toEqual([
    { pinned: true },
  ])
})

test("what is not a link or a whole posting is refused, and one add runs at a time", async () => {
  expect(await addJob("hello")).toEqual({
    error: "Paste a link to the posting, or its whole text.",
  })

  serve()
  reviewing()
  const first = await addJob("https://example.com/jobs/1")
  expect(await addJob("https://example.com/jobs/2")).toEqual({
    error: "Provenfit is still adding the last job.",
  })
  await eventsOf(first.taskId!)
})

test("an add a restart cut off is closed as failed, and says so", async () => {
  await query(
    "insert into tasks (kind, state, started_at) values ('add_job', 'running', now() - interval '1 hour')",
  )

  expect(await lastAddedJob()).toMatchObject({
    running: false,
    error: "Provenfit restarted before this finished.",
  })
})
