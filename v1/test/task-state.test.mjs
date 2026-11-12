import assert from "node:assert/strict"
import { test } from "node:test"

import {
  MISSING,
  elapsed,
  foldTask,
  followTask,
  initialTask,
} from "@/lib/task-state"

const ndjson = (...lines) =>
  new Response(lines.map((line) => `${JSON.stringify(line)}\n`).join(""), {
    headers: { "Content-Type": "application/x-ndjson" },
  })

/** A fetch that answers each call with the next response in turn, and records what it was asked. */
function stubFetch(...responses) {
  const urls = []
  const fetch = async (url) => {
    urls.push(url)
    const next = responses.shift()
    if (!next) throw new Error("No more responses")
    return typeof next === "function" ? next() : next
  }
  return { fetch, urls }
}

test("the follow loop reconnects after an early close, resumes at the last seq, and stops at the terminal event", async () => {
  const { fetch, urls } = stubFetch(
    ndjson(
      { seq: 1, type: "started" },
      { seq: 2, type: "stage", stage: "fetch", status: "running" }
    ),
    // A restart: the stream ends with nothing new, then the server is down for a moment.
    ndjson({ type: "ping" }),
    () => {
      throw new TypeError("fetch failed")
    },
    new Response("Bad gateway", { status: 502 }),
    // A repeat of seq 2 is dropped; the stream carries on at 3.
    ndjson(
      { seq: 2, type: "stage", stage: "fetch", status: "running" },
      { seq: 3, type: "stage", stage: "fetch", status: "done" },
      { seq: 4, type: "done", result: { runId: "r1" } },
      { seq: 5, type: "late" }
    )
  )
  const waits = []
  const seen = []
  const how = await followTask("t 1", (event) => seen.push(event), {
    signal: new AbortController().signal,
    fetch,
    wait: async (ms) => void waits.push(ms),
  })

  assert.equal(how, "ended")
  assert.deepEqual(
    seen.map((e) => e.seq),
    [1, 2, 3, 4]
  )
  assert.deepEqual(urls, [
    "/api/tasks/t%201/events?after=0",
    "/api/tasks/t%201/events?after=2",
    "/api/tasks/t%201/events?after=2",
    "/api/tasks/t%201/events?after=2",
    "/api/tasks/t%201/events?after=2",
  ])
  assert.deepEqual(waits, [1000, 2000, 4000, 8000])
})

test("the follow loop backs off to 10 s at most", async () => {
  const { fetch } = stubFetch(
    ...Array.from({ length: 7 }, () => ndjson()),
    ndjson({ seq: 1, type: "cancelled", by: "user" })
  )
  const waits = []
  await followTask("t1", () => {}, {
    signal: new AbortController().signal,
    fetch,
    wait: async (ms) => void waits.push(ms),
  })
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 10_000, 10_000, 10_000])
})

test("a 404 gives the no-longer-exists state", async () => {
  const { fetch } = stubFetch(new Response("{}", { status: 404 }))
  const how = await followTask("gone", () => assert.fail("no events"), {
    signal: new AbortController().signal,
    fetch,
  })
  assert.equal(how, "missing")
  assert.equal(MISSING, "This task no longer exists.")
})

test("an abort stops the loop while it waits", async () => {
  const controller = new AbortController()
  const { fetch } = stubFetch(ndjson())
  const how = await followTask("t1", () => {}, {
    signal: controller.signal,
    fetch,
    wait: async () => controller.abort(),
  })
  assert.equal(how, "aborted")
})

test("the fold sums usage, keeps stages in order, and hands other events to reduce", () => {
  const events = [
    { seq: 1, type: "started", at: "2026-10-30T10:00:00.000Z" },
    {
      seq: 2,
      type: "stage",
      stage: "fetch",
      status: "running",
      detail: "Reading boards",
    },
    { seq: 3, type: "sources", count: 3 },
    {
      seq: 4,
      type: "usage",
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.01,
    },
    { seq: 5, type: "usage", inputTokens: 50, outputTokens: 5, costUsd: null },
    { seq: 6, type: "stage", stage: "fetch", status: "done", detail: "" },
    {
      seq: 7,
      type: "stage",
      stage: "rank",
      status: "running",
      detail: "Ranking 40",
    },
    {
      seq: 8,
      type: "warning",
      code: "ats-missing",
      message: "No score",
      step: "ats",
    },
    {
      seq: 8,
      type: "warning",
      code: "ats-missing",
      message: "No score",
      step: "ats",
    },
    { type: "ping" },
    {
      seq: 9,
      type: "failed",
      message: "The model returned nothing.",
      step: "rank",
    },
  ]
  const reduce = (state, event) => [...state, event.type]
  const task = events.reduce(
    (task, event) => foldTask(task, event, reduce),
    initialTask("t1", [])
  )

  assert.equal(task.status, "failed")
  assert.equal(task.error, "The model returned nothing.")
  assert.equal(task.startedAt, "2026-10-30T10:00:00.000Z")
  assert.deepEqual(task.stage, {
    stage: "rank",
    status: "running",
    detail: "Ranking 40",
  })
  assert.deepEqual(
    task.stages.map((s) => [s.stage, s.status]),
    [
      ["fetch", "done"],
      ["rank", "running"],
    ]
  )
  assert.equal(task.tokens, 175)
  assert.equal(task.costUsd, 0.01)
  assert.equal(task.warnings.length, 1)
  assert.deepEqual(task.state, ["sources"])
  assert.equal(task.seq, 9)
})

test("the fold ends done with the result, and a deadline cancel keeps its message", () => {
  const done = foldTask(initialTask("t1"), {
    seq: 1,
    type: "done",
    result: { applicationId: "a1" },
  })
  assert.equal(done.status, "done")
  assert.deepEqual(done.result, { applicationId: "a1" })

  const user = foldTask(initialTask("t1"), {
    seq: 1,
    type: "cancelled",
    by: "user",
  })
  assert.equal(user.status, "cancelled")
  assert.equal(user.error, null)
  const deadline = foldTask(initialTask("t1"), {
    seq: 1,
    type: "cancelled",
    by: "deadline",
    message: "Stopped after 6 minutes at write.",
  })
  assert.equal(deadline.error, "Stopped after 6 minutes at write.")

  assert.equal(initialTask(null).status, "idle")
  assert.equal(initialTask("t1").status, "running")
})

test("elapsed time runs to now while the task runs and stops at its terminal event", () => {
  const start = Date.parse("2026-10-30T10:00:00.000Z")
  const started = foldTask(initialTask("t1"), {
    seq: 1,
    type: "started",
    at: "2026-10-30T10:00:00.000Z",
    kind: "search",
  })
  assert.equal(started.kind, "search")
  assert.equal(elapsed(started, start + 42_000), 42_000)
  assert.equal(elapsed(initialTask("t1"), start), 0)

  const usage = foldTask(started, {
    seq: 2,
    type: "usage",
    inputTokens: 900,
    outputTokens: 100,
    costUsd: 0.004,
  })
  const ended = foldTask(usage, {
    seq: 3,
    type: "done",
    at: "2026-10-30T10:01:05.000Z",
    result: null,
  })
  assert.equal(ended.endedAt, "2026-10-30T10:01:05.000Z")
  assert.equal(ended.elapsedMs, 65_000)
  // A page opened later still shows how long it took, not how long ago it started.
  assert.equal(elapsed(ended, start + 3_600_000), 65_000)
  assert.equal(ended.tokens, 1000)
  assert.equal(ended.costUsd, 0.004)

  const old = foldTask(initialTask("t2"), { seq: 1, type: "started" })
  assert.equal(old.kind, null)
})
