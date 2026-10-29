import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const {
  RESTARTED,
  cancelTask,
  currentTask,
  failOrphans,
  fallible,
  shared,
  startTask,
  untilSettled,
} = await import("@/lib/tasks")
const { readNdjson } = await import("@/lib/ndjson")
const eventsRoute = await import("@/app/api/tasks/[id]/events/route")
const taskRoute = await import("@/app/api/tasks/[id]/route")
const cancelRoute = await import("@/app/api/tasks/[id]/cancel/route")
const tasksRoute = await import("@/app/api/tasks/route")

const start = (subject, work, budgetMs = 60_000) =>
  startTask("test", { subject, input: { subject }, budgetMs }, work)
const events = (id) =>
  query(
    "select seq, type, payload from task_events where task_id = $1 order by seq",
    [id]
  )
const row = async (id) =>
  (await query("select * from tasks where id = $1", [id]))[0]
const untilAborted = (task) =>
  new Promise((_, reject) =>
    task.signal.addEventListener("abort", () => reject(task.signal.reason))
  )

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const context = (id) => ({ params: Promise.resolve({ id }) })
const url = (path) => `http://localhost/api/tasks${path}`
/** Reads the events endpoint to its end, or until the signal aborts. */
async function follow(id, after, signal) {
  const response = await eventsRoute.GET(
    new Request(url(`/${id}/events?after=${after}`), { signal }),
    context(id)
  )
  assert.equal(response.status, 200)
  assert.match(response.headers.get("content-type"), /application\/x-ndjson/)
  const lines = []
  await readNdjson(response, (line) => lines.push(line), signal)
  return lines
}
const readRow = async (id) =>
  taskRoute.GET(new Request(url(`/${id}`)), context(id))

before(async () => {
  // Only this file's kind: other test files run at the same time and keep their own tasks.
  if (!unreachable) await query("delete from tasks where kind = 'test'")
})
after(() => globalThis.provenfitPool?.end())

test(
  "a task's events arrive in order with no gaps and end with done",
  options,
  async () => {
    const started = await start("test:order", async (task) => {
      assert.equal(currentTask(), task)
      await task.stage("fetch", "running")
      // Parallel emits, like the usage events of parallel reviews, share one chain and never race for a seq.
      await Promise.all(
        Array.from({ length: 20 }, (_, i) => task.emit("usage", { i }))
      )
      await new Promise((resolve) => setTimeout(resolve, 5))
      assert.equal(currentTask()?.id, task.id)
      void task.stage("fetch", "done")
      return { runId: "r1" }
    })
    const id = started.taskId
    await untilSettled(id)

    const list = await events(id)
    assert.deepEqual(
      list.map((e) => e.seq),
      list.map((_, i) => i + 1)
    )
    assert.deepEqual(
      list.map((e) => e.type),
      ["started", "stage", ...Array(20).fill("usage"), "stage", "done"]
    )
    assert.deepEqual(
      list.filter((e) => e.type === "usage").map((e) => e.payload.i),
      Array.from({ length: 20 }, (_, i) => i)
    )
    assert.deepEqual(list.at(-1).payload, { result: { runId: "r1" } })

    const task = await row(id)
    assert.equal(task.status, "done")
    assert.deepEqual(task.result, { runId: "r1" })
    assert.deepEqual(task.input, { subject: "test:order" })
    assert.ok(task.finished_at)
  }
)

test("an append after the terminal event is dropped", options, async () => {
  let late
  const { taskId } = await start("test:late", async (task) => {
    late = task
    return {}
  })
  await untilSettled(taskId)
  const before = await events(taskId)

  assert.equal(await late.emit("usage", { costUsd: 1 }), undefined)
  assert.equal(await late.stage("write", "running"), undefined)
  assert.deepEqual(await events(taskId), before)
  assert.equal(before.at(-1).type, "done")
})

test("cancel aborts the signal and ends cancelled", options, async () => {
  let signal
  const { taskId } = await start("test:cancel", (task) => {
    signal = task.signal
    return untilAborted(task)
  })

  assert.equal(await cancelTask(taskId), "cancelled")
  assert.equal(signal.aborted, true)

  const task = await row(taskId)
  assert.equal(task.status, "cancelled")
  assert.ok(task.cancel_requested_at)
  const list = await events(taskId)
  assert.deepEqual(list.at(-1), {
    seq: list.length,
    type: "cancelled",
    payload: { by: "user" },
  })
  // A second cancel changes nothing, and a task that finished first is not reported as cancelled.
  assert.equal(await cancelTask(taskId), "cancelled")
  const finished = await start("test:cancel", async () => ({}))
  await untilSettled(finished.taskId)
  assert.equal(await cancelTask(finished.taskId), "done")
  assert.equal(await cancelTask("no-such-task"), undefined)
})

test(
  "work that ignores its signal still ends cancelled at once and frees the subject",
  options,
  async () => {
    let release
    const { taskId } = await start(
      "test:ignores",
      () => new Promise((resolve) => (release = resolve))
    )

    assert.equal(await cancelTask(taskId), "cancelled")
    assert.equal((await row(taskId)).status, "cancelled")
    const next = await start("test:ignores", async () => ({}))
    assert.ok(next.taskId)
    await untilSettled(next.taskId)

    // The abandoned work finishing later writes nothing.
    const before = await events(taskId)
    release({ late: true })
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.deepEqual(await events(taskId), before)
    assert.equal((await row(taskId)).status, "cancelled")
  }
)

test(
  "a result that cannot be stored ends failed and frees the subject",
  options,
  async () => {
    const { taskId } = await start("test:bigint", async () => ({ count: 1n }))
    await untilSettled(taskId)

    const task = await row(taskId)
    assert.equal(task.status, "failed")
    assert.equal(task.result, null)
    assert.match(task.error, /^Could not save the result: .*BigInt/)
    const list = await events(taskId)
    assert.deepEqual(
      list.map((e) => e.type),
      ["started", "failed"]
    )
    const next = await start("test:bigint", async () => ({}))
    assert.ok(next.taskId)
    await untilSettled(next.taskId)
  }
)

test(
  "a second start on the same subject returns the live id",
  options,
  async () => {
    let release
    const first = await start(
      "test:subject",
      () => new Promise((resolve) => (release = resolve))
    )
    const second = await start("test:subject", async () =>
      assert.fail("A second task on a live subject must not run")
    )
    assert.deepEqual(second, { conflict: first.taskId })

    release({})
    await untilSettled(first.taskId)
    const third = await start("test:subject", async () => ({}))
    assert.ok(third.taskId)
    assert.notEqual(third.taskId, first.taskId)
    await untilSettled(third.taskId)
  }
)

test(
  "work inside shared() sees no signal and survives the cancel",
  options,
  async () => {
    let sharedWork
    const { taskId } = await start("test:shared", (task) => {
      sharedWork = shared(async () => {
        const seen = currentTask()
        await new Promise((resolve) => setTimeout(resolve, 100))
        return { seen, after: currentTask(), value: 42 }
      })
      return untilAborted(task)
    })

    await cancelTask(taskId)
    await untilSettled(taskId)
    assert.equal((await row(taskId)).status, "cancelled")
    assert.deepEqual(await sharedWork, {
      seen: undefined,
      after: undefined,
      value: 42,
    })
  }
)

test(
  "a thrown error ends failed and names the running stage",
  options,
  async () => {
    const { taskId } = await start("test:failed", async (task) => {
      await task.stage("write", "running")
      throw new Error("The model returned nothing.")
    })
    await untilSettled(taskId)

    const task = await row(taskId)
    assert.equal(task.status, "failed")
    assert.equal(task.error, "The model returned nothing.")
    assert.deepEqual((await events(taskId)).at(-1).payload, {
      message: "The model returned nothing.",
      step: "write",
    })
  }
)

test(
  "the deadline aborts the task and says where it stopped",
  options,
  async () => {
    const { taskId } = await start(
      "test:deadline",
      async (task) => {
        await task.stage("judge", "running")
        return untilAborted(task)
      },
      600
    )
    await untilSettled(taskId)

    const task = await row(taskId)
    assert.equal(task.status, "cancelled")
    assert.equal(task.error, "Stopped after 1 second at judge.")
    assert.deepEqual((await events(taskId)).at(-1).payload, {
      by: "deadline",
      message: "Stopped after 1 second at judge.",
    })
  }
)

test(
  "the startup check fails a stale running task and leaves a fresh one",
  options,
  async () => {
    await query(
      `insert into tasks (id, kind, subject, heartbeat_at, deadline_at) values
       ('orphan-stale', 'test', 'test:stale', now() - interval '2 minutes', now() + interval '1 hour'),
       ('orphan-fresh', 'test', 'test:fresh', now(), now() + interval '1 hour')`
    )

    assert.equal(await failOrphans(), 1)

    const stale = await row("orphan-stale")
    assert.equal(stale.status, "failed")
    assert.equal(stale.error, "Provenfit restarted during this run")
    assert.equal(RESTARTED, stale.error)
    assert.deepEqual(await events("orphan-stale"), [
      {
        seq: 1,
        type: "failed",
        payload: { message: "Provenfit restarted during this run", step: null },
      },
    ])

    const fresh = await row("orphan-fresh")
    assert.equal(fresh.status, "running")
    assert.equal(fresh.error, null)
    assert.deepEqual(await events("orphan-fresh"), [])
  }
)

test(
  "the stream sends every event once and in order from any seq, ending at the terminal one",
  options,
  async () => {
    const { taskId } = await start("test:follow", async (task) => {
      for (let i = 1; i <= 6; i++) {
        await task.emit("tick", { i })
        await sleep(150)
      }
      return { ticks: 6 }
    })
    const fromStart = follow(taskId, 0)
    await sleep(400)
    const n = (await events(taskId)).length
    const fromN = follow(taskId, n)
    const [all, rest] = await Promise.all([fromStart, fromN])

    const stored = await events(taskId)
    assert.ok(n >= 2 && n < stored.length, `the second reader joined at ${n}`)
    assert.deepEqual(
      all.map((e) => e.seq),
      stored.map((e) => e.seq)
    )
    assert.deepEqual(
      rest.map((e) => e.seq),
      stored.slice(n).map((e) => e.seq)
    )
    assert.deepEqual(
      all.map(({ seq, type, at, ...payload }) => {
        assert.ok(at)
        return { seq, type, payload }
      }),
      stored
    )
    assert.equal(all.at(-1).type, "done")
    assert.deepEqual(all.at(-1).result, { ticks: 6 })
  }
)

test(
  "a stream on a task whose heartbeat went stale ends with failed",
  options,
  async () => {
    await query(
      `insert into tasks (id, kind, subject, heartbeat_at, deadline_at) values
       ('follow-stale', 'test', 'test:follow-stale', now() - interval '2 minutes', now() + interval '1 hour'),
       ('read-stale', 'test', 'test:read-stale', now() - interval '2 minutes', now() + interval '1 hour')`
    )
    await query(
      `insert into task_events (task_id, seq, type, payload) values
       ('follow-stale', 1, 'started', '{}'),
       ('follow-stale', 2, 'stage', '{"stage": "fetch", "status": "running"}')`
    )

    const lines = await follow("follow-stale", 1)
    assert.deepEqual(
      lines.map(({ seq, type, message }) => ({ seq, type, message })),
      [
        { seq: 2, type: "stage", message: undefined },
        { seq: 3, type: "failed", message: RESTARTED },
      ]
    )
    assert.equal((await row("follow-stale")).status, "failed")

    const read = await readRow("read-stale")
    assert.equal(read.status, 200)
    const task = await read.json()
    assert.equal(task.status, "failed")
    assert.equal(task.error, RESTARTED)
    assert.equal(task.stale, undefined)
    assert.equal((await events("read-stale")).at(-1).type, "failed")
  }
)

test(
  "a live heartbeat from another process is left alone, and closing the reader leaves the task",
  options,
  async () => {
    // No task in this process owns the row: it stands for one that Docker runs next to npm run dev.
    await query(
      `insert into tasks (id, kind, subject, heartbeat_at, deadline_at)
       values ('follow-elsewhere', 'test', 'test:elsewhere', now() - interval '20 seconds', now() + interval '1 hour')`
    )
    await query(
      "insert into task_events (task_id, seq, type) values ('follow-elsewhere', 1, 'started')"
    )

    const lines = await follow("follow-elsewhere", 0, AbortSignal.timeout(1000))
    assert.deepEqual(
      lines.map((e) => e.type),
      ["started"]
    )
    assert.equal(
      (await (await readRow("follow-elsewhere")).json()).status,
      "running"
    )
    assert.equal((await row("follow-elsewhere")).status, "running")
    assert.equal((await events("follow-elsewhere")).length, 1)
  }
)

test(
  "cancel through the endpoint ends the task cancelled, and the stream shows it",
  options,
  async () => {
    const { taskId } = await start("test:cancel-endpoint", async (task) => {
      await task.stage("judge", "running", "Reviewing 2 of 6")
      return untilAborted(task)
    })

    // A reader that goes away does not stop the task.
    await follow(taskId, 0, AbortSignal.timeout(300))
    assert.equal((await row(taskId)).status, "running")

    const live = await tasksRoute.GET(new Request(url("?live=1")))
    const entry = (await live.json()).find((t) => t.id === taskId)
    assert.equal(entry.kind, "test")
    assert.equal(entry.subject, "test:cancel-endpoint")
    assert.equal(entry.stage, "judge")
    assert.equal(entry.detail, "Reviewing 2 of 6")
    assert.ok(entry.createdAt)

    const following = follow(taskId, 0)
    await sleep(100)
    const response = await cancelRoute.POST(
      new Request(url(`/${taskId}/cancel`), { method: "POST" }),
      context(taskId)
    )
    assert.equal(response.status, 202)
    assert.deepEqual(await response.json(), { status: "cancelled" })

    const lines = await following
    assert.deepEqual(
      lines.map((e) => e.type),
      ["started", "stage", "cancelled"]
    )
    assert.equal(lines.at(-1).by, "user")
    assert.equal((await row(taskId)).status, "cancelled")
    const after = await tasksRoute.GET(new Request(url("?live=1")))
    assert.ok(!(await after.json()).some((t) => t.id === taskId))
  }
)

test("a missing task answers 404, and a bad request 400", options, async () => {
  assert.equal((await readRow("no-such-task")).status, 404)
  const stream = await eventsRoute.GET(
    new Request(url("/no-such-task/events?after=0")),
    context("no-such-task")
  )
  assert.equal(stream.status, 404)
  const cancel = await cancelRoute.POST(
    new Request(url("/no-such-task/cancel"), { method: "POST" }),
    context("no-such-task")
  )
  assert.equal(cancel.status, 404)

  for (const after of ["-1", "1.5", "two"]) {
    const response = await eventsRoute.GET(
      new Request(url(`/follow-stale/events?after=${after}`)),
      context("follow-stale")
    )
    assert.equal(response.status, 400, `after=${after}`)
  }
  assert.equal((await tasksRoute.GET(new Request(url("")))).status, 400)
})

test(
  "a reader that already has the terminal event gets nothing more, and a pruned task still ends",
  options,
  async () => {
    const { taskId } = await start("test:reconnect", async () => ({ ok: 1 }))
    await untilSettled(taskId)
    const all = await follow(taskId, 0)
    assert.equal(all.at(-1).type, "done")

    assert.deepEqual(await follow(taskId, all.at(-1).seq), [])
    assert.deepEqual(await follow(taskId, all.at(-1).seq + 5), [])

    await query("delete from task_events where task_id = $1", [taskId])
    const pruned = await follow(taskId, 0)
    assert.deepEqual(
      pruned.map(({ seq, type, result }) => ({ seq, type, result })),
      [{ seq: 1, type: "done", result: { ok: 1 } }]
    )
  }
)

test(
  "fallible turns a throw into a warning event and an undefined result",
  options,
  async () => {
    let value
    const { taskId } = await start("fallible", async () => {
      value = await fallible("ats", "ats-missing", async () => {
        throw new Error("Scorer down")
      })
      return {}
    })
    await untilSettled(taskId)
    assert.equal(value, undefined)
    assert.equal((await row(taskId)).status, "done")
    const warning = (await events(taskId)).find((e) => e.type === "warning")
    assert.deepEqual(warning.payload, {
      code: "ats-missing",
      message: "Scorer down",
      step: "ats",
    })
  }
)

test("fallible logs the failure when no task runs", async (t) => {
  const warn = t.mock.method(console, "warn", () => {})
  const value = await fallible("check", "claims-unchecked", async () => {
    throw new Error("Checker down")
  })
  assert.equal(value, undefined)
  assert.equal(warn.mock.callCount(), 1)
  assert.match(
    warn.mock.calls[0].arguments[0],
    /claims-unchecked.*Checker down/
  )
})

test("fallible stores a failure in its record, and a later success clears it", async (t) => {
  t.mock.method(console, "warn", () => {})
  const warnings = { "score-missing": "Earlier" }
  await fallible(
    "ats",
    "ats-missing",
    async () => {
      throw new Error("Scorer down")
    },
    warnings
  )
  assert.deepEqual(warnings, {
    "score-missing": "Earlier",
    "ats-missing": "Scorer down",
  })
  assert.equal(
    await fallible("ats", "ats-missing", async () => 72, warnings),
    72
  )
  assert.deepEqual(warnings, { "score-missing": "Earlier" })
})

test(
  "a cancel inside fallible still ends the task cancelled",
  options,
  async () => {
    let reached = false
    const { taskId } = await start("fallible-cancel", async (task) => {
      await fallible("check", "claims-unchecked", () => untilAborted(task))
      reached = true
      return {}
    })
    await cancelTask(taskId)
    assert.equal((await row(taskId)).status, "cancelled")
    assert.equal(reached, false)
    const types = (await events(taskId)).map((e) => e.type)
    assert.ok(!types.includes("warning"))
  }
)
