import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import pg from "pg"

// Its own database, so the orphan check never touches real tasks. DATABASE_URL is set before lib/db loads,
// since the pool reads it once.
const base = new URL(
  process.env.DATABASE_URL ??
    "postgres://provenfit:provenfit@localhost:7587/provenfit"
)
const testUrl = new URL(base)
testUrl.pathname = "/provenfit_test"

async function createDatabase() {
  const admin = new pg.Client({ connectionString: base.href })
  await admin.connect()
  try {
    const { rowCount } = await admin.query(
      "select 1 from pg_database where datname = 'provenfit_test'"
    )
    if (!rowCount) await admin.query("create database provenfit_test")
  } finally {
    await admin.end()
  }
}

// CI runs Postgres, so there an unreachable database fails the run. Locally the rest of the suite still runs.
const unreachable = await createDatabase().then(
  () => undefined,
  (error) => {
    if (process.env.CI) throw error
    return `Postgres is not reachable (${error.message}). Start it with: docker compose up -d`
  }
)
const options = { skip: unreachable }

process.env.DATABASE_URL = testUrl.href
const { query } = await import("@/lib/db")
const {
  RESTARTED,
  cancelTask,
  currentTask,
  failOrphans,
  shared,
  startTask,
  untilSettled,
} = await import("@/lib/tasks")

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

before(async () => {
  if (!unreachable) await query("truncate tasks cascade")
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
