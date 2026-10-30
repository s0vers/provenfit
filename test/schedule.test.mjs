import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { scheduleOwned, schedulesHere, startSchedules } = await import(
  "@/lib/schedule"
)
const { liveTasks } = await import("@/lib/tasks/follow")
const taskRoute = await import("@/app/api/tasks/[id]/route")
const cancelRoute = await import("@/app/api/tasks/[id]/cancel/route")

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const context = (id) => ({ params: Promise.resolve({ id }) })
const url = (path) => `http://localhost/api/tasks${path}`

async function until(check, ms = 5_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error("Timed out waiting.")
    await sleep(25)
  }
}

after(async () => {
  if (!unreachable) await query("delete from tasks where kind = 'test-process'")
})

test("only one of two schedulers runs a job, and the other takes over when it stops", options, async () => {
  const name = `test job ${Date.now()}`
  const runs = { a: 0, b: 0 }
  const scheduler = (key) =>
    scheduleOwned(
      {
        name,
        firstMs: 0,
        everyMs: 20,
        run: async () => {
          runs[key]++
        },
      },
      { retryMs: 100 }
    )
  const a = scheduler("a")
  const b = scheduler("b")
  try {
    await until(() => runs.a + runs.b >= 5)
    await sleep(300)
    assert.equal(a.owns() + b.owns(), 1, "exactly one owns the job")
    const [owner, waiting] = a.owns() ? ["a", "b"] : ["b", "a"]
    assert.ok(runs[owner] >= 5)
    assert.equal(runs[waiting], 0)

    await (owner === "a" ? a : b).stop()
    await until(() => runs[waiting] > 0)
    assert.ok((owner === "a" ? b : a).owns())
  } finally {
    await Promise.all([a.stop(), b.stop()])
  }
})

test("a run still going skips the next tick", options, async () => {
  let running = 0
  let most = 0
  const schedule = scheduleOwned({
    name: `slow job ${Date.now()}`,
    firstMs: 0,
    everyMs: 10,
    run: async () => {
      most = Math.max(most, ++running)
      await sleep(100)
      running--
    },
  })
  try {
    await sleep(400)
    assert.equal(most, 1)
  } finally {
    await schedule.stop()
  }
})

test("the web app leaves the schedules to the worker when SCHEDULER=worker", async () => {
  assert.equal(schedulesHere("web", {}), true)
  assert.equal(schedulesHere("web", { SCHEDULER: "web" }), true)
  assert.equal(schedulesHere("web", { SCHEDULER: "worker" }), false)
  assert.equal(schedulesHere("worker", { SCHEDULER: "worker" }), true)

  const before = process.env.SCHEDULER
  process.env.SCHEDULER = "worker"
  try {
    assert.deepEqual(await startSchedules("web"), [])
  } finally {
    if (before === undefined) delete process.env.SCHEDULER
    else process.env.SCHEDULER = before
  }
})

test("a task another process runs is listed, read and cancelled from this one", options, async () => {
  const child = spawn(
    process.execPath,
    [
      "--no-warnings",
      "--import",
      "./scripts/ts-register.mjs",
      "test/fixtures/task-process.mjs",
      `other process ${Date.now()}`,
    ],
    { env: process.env, stdio: ["ignore", "pipe", "inherit"] }
  )
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]()
  const next = async () => JSON.parse((await lines.next()).value)
  try {
    const { taskId } = await next()
    assert.ok(taskId)

    assert.ok(
      (await liveTasks()).some((t) => t.id === taskId),
      "the sidebar lists it"
    )
    const read = await taskRoute.GET(
      new Request(url(`/${taskId}`)),
      context(taskId)
    )
    assert.equal((await read.json()).status, "running")

    const cancelled = await cancelRoute.POST(
      new Request(url(`/${taskId}/cancel`), { method: "POST" }),
      context(taskId)
    )
    assert.equal(cancelled.status, 202)
    // This process does not run it, so it is still running until its own process sees the cancel on a heartbeat.
    assert.equal((await cancelled.json()).status, "running")

    assert.deepEqual(await next(), { ended: "cancelled" })
    const [row] = await query(
      "select status, cancel_requested_at from tasks where id = $1",
      [taskId]
    )
    assert.equal(row.status, "cancelled")
    assert.ok(row.cancel_requested_at)
  } finally {
    child.kill()
  }
})
