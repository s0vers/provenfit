import { readFileSync } from "node:fs"

import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import { addJob, stopAdding } from "@/app/actions"
import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { setSetting } from "@/lib/settings"
import * as skills from "@/lib/skills"
import { runSkill } from "@/lib/skills"
import * as page from "@/lib/web/page"
import { addedJobs } from "@/lib/jobs/added"
import { pastedKey } from "@/lib/skills/read-posting"
import { jobRow } from "@/lib/jobs/list"
import { jobThread, messagesIn } from "@/lib/threads"
import { addedWithState, lastAddedJob, linksIn } from "@/lib/worker/add-jobs"
import { startTask, watchTask, type TaskEvent } from "@/lib/worker/tasks"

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

const serve = () =>
  vi.spyOn(page, "fetchHtml").mockResolvedValue({
    url: new URL("https://example.com/jobs/1?utm_source=board"),
    html: readFileSync("test/fixtures/graph-page.html", "utf8"),
  })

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

test("one link added on the Jobs page opens a chat where it is read and reviewed, which becomes the job's chat", async () => {
  serve()
  const model = reviewing()

  const sent = await addJob("https://example.com/jobs/1")
  expect(sent).toEqual({ chat: expect.any(String), taskId: expect.any(String) })
  const events = await eventsOf(sent.taskId!)

  const [stored] = await query<{ id: string }>("select id from jobs")
  expect(events).toContainEqual({ type: "result", result: { jobId: stored.id } })
  expect(events.at(-1)).toEqual({ type: "end", state: "done" })
  expect(model.doGenerateCalls).toHaveLength(2)
  expect(
    await query("select kind, subject_id, title from threads where id = $1", [sent.chat]),
  ).toEqual([{ kind: "job", subject_id: stored.id, title: expect.stringMatching(/ at /) }])
  const said = await messagesIn(sent.chat!)
  expect(said.map((message) => [message.role, message.text, message.result?.kind])).toEqual([
    ["user", "Add this job: https://example.com/jobs/1", undefined],
    ["agent", "", "read_posting"],
    ["agent", "", "review_job"],
  ])
  const added = await addedJobs(0)
  expect(added.rows.map((row) => [row.jobId, row.added, row.proof])).toEqual([
    [stored.id, true, ["open"]],
  ])
})

test("a single add running in its chat is never shown on the Jobs page as a batch", async () => {
  const fetched = held()
  servePerLink({ link: "https://example.com/jobs/1", until: fetched.until })
  reviewingEach()

  const sent = await addJob("https://example.com/jobs/1")
  expect(sent.chat).toBeDefined()
  expect(await lastAddedJob()).toBeNull()
  fetched.release()
  await eventsOf(sent.taskId!)
  expect(await lastAddedJob()).toBeNull()
})

test("a link already stored opens its chat at once, spends nothing, and moves to the top of what was added", async () => {
  serve()
  reviewing()
  const first = await addJob("https://example.com/jobs/1")
  await eventsOf(first.taskId!)
  await query("update jobs set added_at = now() - interval '1 hour'")
  const [{ id: other }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding, added_at)
     values ('pasted', 'x2', 'https://example.com/other', 'Data Engineer', 'Lumen', '{}',
             array_fill(0.1::float8, array[768])::vector, now() - interval '1 minute')
     returning id`,
  )
  expect((await addedJobs(0)).rows[0].jobId).toBe(other)
  const model = reviewing()

  const again = await addJob("https://example.com/jobs/1?utm_source=newsletter")

  console.log(
    "AGAIN",
    JSON.stringify(again),
    JSON.stringify(first),
    JSON.stringify(await query("select source, title from jobs")),
  )
  expect(again).toEqual({ chat: first.chat })
  expect(model.doGenerateCalls).toHaveLength(0)
  expect(await query("select count(*)::int as jobs from jobs")).toEqual([{ jobs: 2 }])
  expect((await addedJobs(0)).rows.map((row) => row.title)).toEqual([
    expect.not.stringMatching(/Data Engineer/),
    "Data Engineer",
  ])
})

test("adding a job that already has a chat opens that chat, and never leaves a second one", async () => {
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('remotive', 'r1', 'https://boards.example.com/7', 'Data Engineer', 'Lumen', '{"description":"x"}',
             array_fill(0.1::float8, array[768])::vector)
     returning id`,
  )
  const known = await addJob("https://boards.example.com/7")
  await query("insert into messages (thread_id, role, text) values ($1, 'user', 'Earlier words')", [
    known.chat,
  ])
  expect(known).toEqual({ chat: expect.any(String) })

  vi.spyOn(skills, "runSkill").mockImplementation(async (name) => {
    if (name !== "read_posting") throw new Error(`unexpected ${name}`)
    return {
      kind: "read_posting",
      jobId: id,
      title: "Data Engineer",
      company: "Lumen",
      location: "",
      remote: false,
      salary: "",
      found: { by: [] },
    } as never
  })
  const sent = await addJob("https://elsewhere.example.com/data-engineer")
  await eventsOf(sent.taskId!)

  expect(
    await query("select id, kind, subject_id from threads where id = any($1::uuid[])", [
      [known.chat, sent.chat],
    ]),
  ).toEqual([{ id: sent.chat, kind: "job", subject_id: id }])
  expect((await messagesIn(sent.chat!)).map((message) => message.text)).toEqual([
    "Earlier words",
    "Add this job: https://elsewhere.example.com/data-engineer",
    "",
  ])
})

test("pasted text already stored opens the job's chat at once and reads nothing", async () => {
  const text = `Data Engineer at Lumen. ${"Build and run data pipelines in Python and SQL. ".repeat(8)}`
  const [{ id }] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('pasted', $1, '', 'Data Engineer', 'Lumen', jsonb_build_object('description', $2::text),
             array_fill(0.1::float8, array[768])::vector)
     returning id`,
    [pastedKey(text), text],
  )
  const model = reviewing()

  const added = await addJob(text)

  expect(added).toEqual({ chat: expect.any(String) })
  expect(await query("select subject_id from threads where id = $1", [added.chat])).toEqual([
    { subject_id: id },
  ])
  expect(model.doGenerateCalls).toHaveLength(0)
  expect((await addedJobs(0)).rows.map((row) => row.jobId)).toEqual([id])
})

test("each job the user added says whether it is being reviewed or its add failed", async () => {
  const ids: string[] = []
  for (const [n, title] of ["Running", "Failed", "Reviewed"].entries()) {
    const [{ id }] = await query<{ id: string }>(
      `insert into jobs (source, external_id, url, title, company, posting, embedding, added_at)
       values ('pasted', $1, '', $2, 'Lumen', '{}', array_fill(0.1::float8, array[768])::vector,
               now() - ($1 || ' minutes')::interval)
       returning id`,
      [String(n), title],
    )
    ids.push(id)
  }
  const chats = await Promise.all(ids.map((id) => jobThread(id)))
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  const running = await startTask("skill", chats[0]!, () => held, String)
  await query(
    "insert into tasks (kind, state, thread_id, error, started_at) values ('add_job', 'failed', $1, 'The page answered 403.', now())",
    [chats[1]],
  )
  await query("update jobs set review = $2, reviewed_at = now() where id = $1", [
    ids[2],
    JSON.stringify({ summary: "Checked.", requirements: [] }),
  ])

  const { rows } = await addedWithState(0)

  expect(rows.map((row) => [row.title, row.state])).toEqual([
    ["Running", "reviewing"],
    ["Failed", "failed"],
    ["Reviewed", null],
  ])
  release()
  await eventsOf(running!)
})

test("what was added shows five at a time, newest first, and a job a search also found says both", async () => {
  await query(
    `insert into searches (id, name, criteria) values ('11111111-1111-4111-8111-111111111111', 'Frontend', '{}')`,
  )
  const ids: string[] = []
  for (let n = 1; n <= 7; n++) {
    const [{ id }] = await query<{ id: string }>(
      `insert into jobs (source, external_id, url, title, company, posting, embedding, added_at)
       values ('remotive', $1, $2, $3, 'Lumen', '{}', array_fill(0.1::float8, array[768])::vector,
               now() - ($1 || ' minutes')::interval)
       returning id`,
      [String(n), `https://example.com/${n}`, `Job ${n}`],
    )
    ids.push(id)
  }
  await query(
    "insert into matches (search_id, job_id) values ('11111111-1111-4111-8111-111111111111', $1)",
    [ids[0]],
  )

  const first = await addedJobs(0)
  expect(first.rows.map((row) => row.title)).toEqual(["Job 1", "Job 2", "Job 3", "Job 4", "Job 5"])
  expect(first.more).toBe(true)
  const rest = await addedJobs(5)
  expect(rest.rows.map((row) => row.title)).toEqual(["Job 6", "Job 7"])
  expect(rest.more).toBe(false)
  expect(first.rows[0]).toMatchObject({ added: true, searches: ["Frontend"] })
  expect(await jobRow(ids[0])).toMatchObject({ added: true, searches: ["Frontend"] })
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

test("what is not a link or a whole posting is refused, and each single add runs in a chat of its own", async () => {
  expect(await addJob("hello")).toEqual({
    error: "Paste a link to the posting, or its whole text.",
  })

  serve()
  reviewing()
  const first = await addJob("https://example.com/jobs/1")
  const second = await addJob("https://example.com/jobs/2")
  expect(second).toEqual({ chat: expect.any(String), taskId: expect.any(String) })
  expect(second.chat).not.toBe(first.chat)
  await Promise.all([eventsOf(first.taskId!), eventsOf(second.taskId!)])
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

const servePerLink = (held?: { link: string; until: Promise<void> }) =>
  vi.spyOn(page, "fetchHtml").mockImplementation(async (link) => {
    if (link.includes("broken")) throw new page.PageError("The page could not be reached.")
    if (held && link === held.link) await held.until
    const team = new URL(link).pathname.split("/").at(-1)
    const html = readFileSync("test/fixtures/graph-page.html", "utf8")
    return {
      url: new URL(link),
      html:
        team === "1"
          ? html
          : html.replaceAll("Platform Engineer", `Platform Engineer, team ${team}`),
    }
  })

const reviewingEach = () => {
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt, abortSignal }) => {
      if (abortSignal?.aborted) throw new DOMException("Stopped", "AbortError")
      return JSON.stringify(prompt).includes("Requirement 1")
        ? says({
            summary: "Checked.",
            verdicts: [{ requirement: 1, status: "open", evidence: [], reason: "No fact." }],
          })
        : says({ requirements: [{ text: "Platform", must: true }] })
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  return model
}

const linkStates = async (taskId: string) => {
  const [{ result }] = await query<{ result: { links: { link: string; state: string }[] } }>(
    "select result from tasks where id = $1",
    [taskId],
  )
  return Object.fromEntries(result.links.map(({ link, state }) => [link, state]))
}

const held = () => {
  let release = () => {}
  const until = new Promise<void>((done) => (release = done))
  return { until, release: () => release() }
}

test("up to ten links, one per line, are one batch, the same posting once, and an eleventh is refused", () => {
  const ten = Array.from({ length: 10 }, (_, index) => `https://example.com/jobs/${index}`)
  expect(linksIn(ten.join("\n"))).toEqual({ kind: "links", links: ten })
  expect(
    linksIn(
      "  https://example.com/a \r\n\nhttps://example.com/a?utm_source=x\nhttps://example.com/b",
    ),
  ).toEqual({ kind: "links", links: ["https://example.com/a", "https://example.com/b"] })
  expect(linksIn([...ten, "https://example.com/jobs/10"].join("\n"))).toEqual({
    kind: "refused",
    error: "Add up to ten links at a time.",
  })
  expect(linksIn("https://example.com/jobs/1")).toEqual({
    kind: "one",
    link: "https://example.com/jobs/1",
  })
  const posting = `Senior engineer\n${"We build things. ".repeat(20)}\nhttps://example.com/apply`
  expect(linksIn(posting)).toEqual({ kind: "text", text: posting })
  expect(linksIn("hello")).toEqual({
    kind: "refused",
    error: "Paste a link to the posting, or its whole text.",
  })
})

test("several new links show their estimate before anything is read, and nothing runs until Go", async () => {
  const fetched = servePerLink()
  const model = reviewingEach()

  const asked = await addJob("https://example.com/jobs/1\nhttps://example.com/jobs/2")

  expect(asked).toEqual({
    estimate: {
      found: [],
      reading: ["https://example.com/jobs/1", "https://example.com/jobs/2"],
      each: expect.closeTo(0.068, 6),
    },
  })
  expect(fetched).not.toHaveBeenCalled()
  expect(model.doGenerateCalls).toHaveLength(0)
  expect(await query("select count(*)::int as tasks from tasks")).toEqual([{ tasks: 0 }])
})

test("an estimate is the median of recent adds per link read, priced at today's models", async () => {
  serve()
  reviewing()
  const first = await addJob("https://example.com/jobs/1")
  await eventsOf(first.taskId!)
  const [{ usd }] = await query<{ usd: number }>(
    "select sum(cost_usd)::float8 as usd from model_calls",
  )

  const asked = await addJob("https://example.com/jobs/7\nhttps://example.com/jobs/8")

  expect(asked.estimate?.each).toBeCloseTo(usd, 9)
})

test("links already stored cost nothing: they are shown and pinned with no estimate and no model", async () => {
  servePerLink()
  reviewingEach()
  const first = await addJob("https://example.com/jobs/1\nhttps://example.com/jobs/3", true)
  await eventsOf(first.taskId!)
  await query("update jobs set pinned_at = null")
  const model = reviewingEach()

  const mixed = await addJob(
    "https://example.com/jobs/1?utm_source=newsletter\nhttps://example.com/jobs/4",
  )
  expect(mixed.estimate).toMatchObject({
    found: [expect.objectContaining({ title: "Platform Engineer" })],
    reading: ["https://example.com/jobs/4"],
  })
  expect(await query("select bool_or(pinned_at is not null) as pinned from jobs")).toEqual([
    { pinned: false },
  ])

  const stored = await addJob(
    "https://example.com/jobs/1?utm_source=newsletter\nhttps://example.com/jobs/3#apply",
  )
  expect(stored).toEqual({ taskId: expect.any(String) })
  const events = await eventsOf(stored.taskId!)

  expect(events.at(-1)).toEqual({ type: "end", state: "done" })
  expect(model.doGenerateCalls).toHaveLength(0)
  expect(await query("select bool_and(pinned_at is not null) as pinned from jobs")).toEqual([
    { pinned: true },
  ])
  expect(await lastAddedJob()).toMatchObject({
    calls: 0,
    links: [
      expect.objectContaining({ state: "found", row: expect.anything() }),
      expect.objectContaining({ state: "found", row: expect.anything() }),
    ],
  })
})

test("a link that fails is named with its reason, and the others carry on and are reviewed", async () => {
  servePerLink()
  const model = reviewingEach()

  const { taskId } = await addJob(
    "https://example.com/jobs/1\nhttps://broken.example.com/jobs/2\nhttps://example.com/jobs/3",
    true,
  )
  const events = await eventsOf(taskId!)

  expect(events.at(-1)).toEqual({ type: "end", state: "done" })
  expect(await linkStates(taskId!)).toEqual({
    "https://example.com/jobs/1": "added",
    "https://broken.example.com/jobs/2": "failed",
    "https://example.com/jobs/3": "added",
  })
  expect(model.doGenerateCalls).toHaveLength(4)
  const last = await lastAddedJob()
  expect(last?.links).toContainEqual(
    expect.objectContaining({
      link: "https://broken.example.com/jobs/2",
      error: "The page could not be reached.",
      row: null,
    }),
  )
  expect(last?.links?.filter((one) => one.row?.pinned)).toHaveLength(2)
})

test("Stop ends the batch and keeps what finished before it", async () => {
  const second = held()
  servePerLink({ link: "https://example.com/jobs/2", until: second.until })
  reviewingEach()

  const { taskId } = await addJob("https://example.com/jobs/1\nhttps://example.com/jobs/2", true)
  const ended = eventsOf(taskId!)
  await vi.waitFor(async () =>
    expect((await linkStates(taskId!))["https://example.com/jobs/1"]).toBe("added"),
  )
  await stopAdding()
  second.release()
  const events = await ended

  expect(events.at(-1)).toEqual({ type: "end", state: "cancelled" })
  expect(await linkStates(taskId!)).toEqual({
    "https://example.com/jobs/1": "added",
    "https://example.com/jobs/2": "failed",
  })
  expect(
    await query(
      "select url, review is not null as reviewed from jobs where url = 'https://example.com/jobs/1'",
    ),
  ).toEqual([{ url: "https://example.com/jobs/1", reviewed: true }])
  expect((await lastAddedJob())?.links).toContainEqual(
    expect.objectContaining({ link: "https://example.com/jobs/2", error: "Stopped." }),
  )
})

test("a batch is one Add task, so a second batch waits for it", async () => {
  const first = held()
  servePerLink({ link: "https://example.com/jobs/1", until: first.until })
  reviewingEach()

  const { taskId } = await addJob("https://example.com/jobs/1\nhttps://example.com/jobs/2", true)
  expect(await addJob("https://example.com/jobs/5\nhttps://example.com/jobs/6", true)).toEqual({
    error: "Provenfit is still adding the last job.",
  })
  expect((await lastAddedJob())?.running).toBe(true)
  first.release()
  await eventsOf(taskId!)
})

test("a link whose read gives no posting is named as failed, never left reading", async () => {
  vi.spyOn(skills, "runSkill").mockResolvedValue({
    kind: "track_application",
  } as Awaited<ReturnType<typeof skills.runSkill>>)

  const { taskId } = await addJob("https://example.com/jobs/1\nhttps://example.com/jobs/2", true)
  const events = await eventsOf(taskId!)

  expect(events.at(-1)).toEqual({ type: "end", state: "done" })
  expect(await linkStates(taskId!)).toEqual({
    "https://example.com/jobs/1": "failed",
    "https://example.com/jobs/2": "failed",
  })
  expect((await lastAddedJob())?.links).toContainEqual(
    expect.objectContaining({ error: "No posting could be read from that link." }),
  )
})
