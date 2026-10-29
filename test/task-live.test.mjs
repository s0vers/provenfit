import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Its own database: these tasks claim real subjects such as "search", which search-task.test claims too.
const unreachable = await testDatabase("provenfit_test_live")
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { startTask, untilSettled } = await import("@/lib/tasks")
const tasksRoute = await import("@/app/api/tasks/route")
const traceRoute = await import("@/app/api/tasks/[id]/trace/route")

const context = (id) => ({ params: Promise.resolve({ id }) })
const live = async () =>
  (await tasksRoute.GET(new Request("http://localhost/api/tasks?live=1"))).json()

/** Starts a task that runs until release() is called, and waits until it has emitted its stage. */
async function hold(kind, subject, input = {}) {
  let release
  const gate = new Promise((resolve) => (release = resolve))
  let staged
  const ready = new Promise((resolve) => (staged = resolve))
  const { taskId } = await startTask(kind, { subject, input }, async (task) => {
    await task.stage("draft", "running", "Writing the letter and resume")
    staged()
    await gate
  })
  await ready
  return {
    taskId,
    release: async () => {
      release()
      await untilSettled(taskId)
    },
  }
}

before(async () => {
  if (unreachable) return
  await query("delete from tasks")
  await query("delete from runs")
  await query("delete from applications")
  await query("delete from llm_calls")
})
after(() => globalThis.provenfitPool?.end())

test(
  "the live list gives each running task what its sidebar link needs",
  options,
  async () => {
    const search = await hold("search", "search")
    await query(
      "insert into runs (id, created_at, status, doc, task_id) values ('run-1', now(), 'running', '{}', $1)",
      [search.taskId]
    )
    const write = await hold("write", "posting:job-1", { runId: "run-0" })
    const knowledge = await hold("resume", "knowledge")

    let list = await live()
    assert.deepEqual(
      list.map((t) => [t.kind, t.subject, t.runId, t.applicationId]),
      [
        ["search", "search", "run-1", null],
        ["write", "posting:job-1", "run-0", null],
        ["resume", "knowledge", null, null],
      ]
    )
    assert.equal(list[1].stage, "draft")
    assert.equal(list[1].detail, "Writing the letter and resume")

    // Once the write has saved its application, the entry links to it.
    await query(
      `insert into applications (id, run_id, created_at, doc) values ('app-1', 'run-0', now(), '{"job":{"id":"job-1"}}')`
    )
    list = await live()
    assert.equal(list.find((t) => t.id === write.taskId).applicationId, "app-1")

    await Promise.all([search, write, knowledge].map((t) => t.release()))
    assert.deepEqual(await live(), [])
  }
)

test("the started event names the kind", options, async () => {
  const { taskId } = await startTask("paste", { subject: "paste:k" }, () =>
    Promise.resolve(null)
  )
  await untilSettled(taskId)
  const [started] = await query(
    "select payload from task_events where task_id = $1 and type = 'started'",
    [taskId]
  )
  assert.deepEqual(started.payload, { kind: "paste" })
})

test(
  "the task trace sums only that task's model calls, by step and model",
  options,
  async () => {
    const run = (purpose, model, taskId, input, ok = true) =>
      query(
        `insert into llm_calls (run_id, task_id, purpose, provider, model, input_tokens, output_tokens, latency_ms, ok)
         values ('run-t', $1, $2, 'anthropic', $3, $4, 10, 100, $5)`,
        [taskId, purpose, model, input, ok]
      )
    const mine = await startTask("check", { subject: "application:t1" }, () =>
      Promise.resolve(null)
    )
    const other = await startTask("check", { subject: "application:t2" }, () =>
      Promise.resolve(null)
    )
    await Promise.all([untilSettled(mine.taskId), untilSettled(other.taskId)])
    await run("check-claims", "claude-haiku-5-5", mine.taskId, 1000)
    await run("check-claims", "claude-haiku-5-5", mine.taskId, 500, false)
    await run("revise", "claude-sonnet-5-5", mine.taskId, 2000)
    await run("check-claims", "claude-haiku-5-5", other.taskId, 9000)

    const response = await traceRoute.GET(
      new Request(`http://localhost/api/tasks/${mine.taskId}/trace`),
      context(mine.taskId)
    )
    assert.equal(response.status, 200)
    const rows = await response.json()
    assert.deepEqual(
      rows.map((r) => [r.purpose, r.calls, r.failed, r.inputTokens]),
      [
        ["check-claims", 2, 1, 1500],
        ["revise", 1, 0, 2000],
      ]
    )
    assert.ok(rows.every((r) => typeof r.costUsd === "number"))

    const missing = await traceRoute.GET(
      new Request("http://localhost/api/tasks/nope/trace"),
      context("nope")
    )
    assert.equal(missing.status, 404)
  }
)
