import assert from "node:assert/strict"
import { createServer } from "node:net"
import { after, test } from "node:test"

import { z } from "zod"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

// A provider that accepts the connection and never answers. The HTTP client may open spare connections, so
// requests are counted by what arrives on them.
const server = createServer()
const sockets = new Set()
let requests = []
server.on("connection", (socket) => {
  sockets.add(socket)
  socket.on("close", () => sockets.delete(socket))
  socket.once("data", (chunk) => {
    if (chunk.toString().startsWith("POST ")) {
      requests.push(socket)
      server.emit("request", socket)
    }
  })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stalled"

const { query } = await import("@/lib/db")
const { routes } = await import("@/lib/ai")
const { generateJson } = await import("@/lib/llm")
const { cancelTask, startTask, untilSettled } = await import("@/lib/tasks")

const write = () =>
  generateJson(z.object({ letter: z.string() }), {
    purpose: "write",
    system: "Write the letter.",
    parts: [{ type: "text", text: "A posting." }],
  })
const subject = () => `posting:stall-${crypto.randomUUID()}`
const events = (id, type) =>
  query(
    "select payload from task_events where task_id = $1 and type = $2 order by seq",
    [id, type]
  ).then((rows) => rows.map((r) => r.payload))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** traceAttempt writes without awaiting, so the rows land a moment after the call fails. */
async function calls(taskId, count) {
  for (let i = 0; i < 40; i++) {
    const rows = await query(
      "select ok, error from llm_calls where task_id = $1 order by id",
      [taskId]
    )
    if (rows.length >= count) return rows
    await sleep(25)
  }
  throw new Error(`Fewer than ${count} llm_calls rows for ${taskId}.`)
}

after(async () => {
  if (!unreachable)
    await query(
      "delete from llm_calls where task_id in (select id from tasks where subject like 'posting:stall-%')"
    ).then(() =>
      query("delete from tasks where subject like 'posting:stall-%'")
    )
  for (const socket of sockets) socket.destroy()
  server.close()
  await globalThis.provenfitPool?.end()
})

test(
  "a stalled write fails within its budget plus one retry, naming the step",
  options,
  async () => {
    routes.write.timeoutMs = 300
    requests = []
    const begun = performance.now()
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      write
    )
    await untilSettled(started.taskId)
    const elapsed = performance.now() - begun

    assert.ok(elapsed >= 600, `failed after ${elapsed} ms, before two tries`)
    assert.ok(elapsed < 1500, `failed after ${elapsed} ms`)
    assert.equal(requests.length, 2)
    const message = "Writing the letter and resume timed out after 0.3 s."
    const [task] = await query(
      "select status, error from tasks where id = $1",
      [started.taskId]
    )
    assert.deepEqual(task, { status: "failed", error: message })
    assert.deepEqual(await events(started.taskId, "retry"), [
      { purpose: "write", attempt: 2, message },
    ])
    const usage = await events(started.taskId, "usage")
    assert.deepEqual(
      usage.map((u) => [u.purpose, u.model, u.ok]),
      [
        ["write", "stalled", false],
        ["write", "stalled", false],
      ]
    )
    const rows = await calls(started.taskId, 2)
    assert.deepEqual(
      rows.map((r) => r.ok),
      [false, false]
    )
  }
)

test(
  "cancelling the task aborts an in-flight call at once, with no retry",
  options,
  async () => {
    routes.write.timeoutMs = 30_000
    requests = []
    const requested = new Promise((resolve) => server.once("request", resolve))
    let outcome
    const started = await startTask(
      "write",
      { subject: subject(), budgetMs: 60_000 },
      () => (outcome = write().then(() => "answered", (error) => error))
    )
    const socket = await requested
    const closed = new Promise((resolve) => socket.once("close", resolve))

    const begun = performance.now()
    assert.equal(await cancelTask(started.taskId), "cancelled")
    const error = await outcome
    await closed
    assert.ok(
      performance.now() - begun < 500,
      `stopped after ${performance.now() - begun} ms`
    )
    assert.ok(error instanceof Error)
    assert.doesNotMatch(error.message, /timed out/)

    await sleep(100)
    assert.equal(requests.length, 1)
    assert.deepEqual(await events(started.taskId, "retry"), [])
    const [row] = await calls(started.taskId, 1)
    assert.equal(row.ok, false)
  }
)
