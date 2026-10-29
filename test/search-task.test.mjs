import assert from "node:assert/strict"
import { after, before, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase()
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { store } = await import("@/lib/store")
const {
  RESTARTED,
  cancelTask,
  liveTask,
  repairLegacyRuns,
  startTask,
  untilSettled,
} = await import("@/lib/tasks")
const searchRoute = await import("@/app/api/search/route")

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const untilAborted = (task) =>
  new Promise((_, reject) =>
    task.signal.addEventListener("abort", () => reject(task.signal.reason))
  )
const newRun = (id, status = "running") => ({
  id,
  criteria: { query: "test", minScore: 70 },
  createdAt: new Date().toISOString(),
  status,
  sources: [],
  jobs: [],
  ranked: [],
  judged: {},
  applications: {},
})
const runRow = async (id) =>
  (
    await query("select status, task_id, doc from runs where id = $1", [id])
  )[0]
const post = (body) =>
  searchRoute.POST(
    new Request("http://localhost/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  )
const criteria = {
  query: "test",
  location: "",
  remoteOnly: false,
  includeSeen: false,
  onlyEligible: true,
  minScore: 70,
  maxJudged: 1,
  maxGenerated: 0,
  sources: ["remoteok"],
}

before(async () => {
  if (unreachable) return
  await query("delete from tasks where subject = 'search' or kind = 'search'")
  await query("delete from runs where id like 'search-task-test-%'")
})
after(() => globalThis.provenfitPool?.end())

test(
  "POST /api/search answers 202 with a task id, and 409 with the live one while it runs",
  options,
  async () => {
    // A stand-in holds the subject, so the second start meets a search that is still running.
    let release
    const holder = await startTask(
      "search",
      { subject: "search" },
      () => new Promise((resolve) => (release = resolve))
    )
    const conflict = await post(criteria)
    assert.equal(conflict.status, 409)
    assert.deepEqual(await conflict.json(), { taskId: holder.taskId })
    assert.equal((await liveTask("search"))?.id, holder.taskId)
    release({})
    await untilSettled(holder.taskId)

    const started = await post(criteria)
    assert.equal(started.status, 202)
    const { taskId } = await started.json()
    assert.equal(typeof taskId, "string")
    assert.notEqual(taskId, holder.taskId)
    // The test database has no resume, so the search fails at once, as a task.
    await untilSettled(taskId)
    const [task] = await query(
      "select kind, subject, status, error, input from tasks where id = $1",
      [taskId]
    )
    assert.equal(task.kind, "search")
    assert.equal(task.subject, "search")
    assert.equal(task.status, "failed")
    assert.match(task.error, /resume/)
    assert.deepEqual(task.input.criteria, criteria)

    const bad = await post({ query: 5 })
    assert.equal(bad.status, 400)
  }
)

test(
  "a failed task fails its run with the same error",
  options,
  async () => {
    const id = "search-task-test-failed"
    const { taskId } = await startTask(
      "search",
      { subject: "search-test:failed" },
      async () => {
        await store.saveRun(newRun(id))
        throw new Error("The boards did not answer.")
      }
    )
    await untilSettled(taskId)
    const run = await runRow(id)
    assert.equal(run.task_id, taskId)
    assert.equal(run.status, "failed")
    assert.equal(run.doc.status, "failed")
    assert.equal(run.doc.error, "The boards did not answer.")
    assert.equal(await store.runOfTask(taskId).then((r) => r?.id), id)
  }
)

test(
  "a cancelled task cancels its run, and its late saves are refused",
  options,
  async () => {
    const id = "search-task-test-cancelled"
    let saved
    const { taskId } = await startTask(
      "search",
      { subject: "search-test:cancelled" },
      async (task) => {
        await store.saveRun(newRun(id))
        await untilAborted(task).catch(() => undefined)
        // Work that ignores the cancel and saves again must not bring the run back to running.
        await sleep(50)
        saved = store.saveRun({ ...newRun(id), judged: { j1: {} } })
        await saved
      }
    )
    await sleep(50)
    assert.equal(await cancelTask(taskId), "cancelled")
    await sleep(150)
    await saved
    const run = await runRow(id)
    assert.equal(run.status, "cancelled")
    assert.equal(run.doc.status, "cancelled")
    assert.deepEqual(run.doc.judged, {})
  }
)

test(
  "a run its task finished keeps its own status, and a save outside the task still lands",
  options,
  async () => {
    const id = "search-task-test-done"
    const { taskId } = await startTask(
      "search",
      { subject: "search-test:done" },
      async () => {
        await store.saveRun(newRun(id, "done"))
        return { runId: id }
      }
    )
    await untilSettled(taskId)
    assert.equal((await runRow(id)).status, "done")
    // Writing an application after the search saves the run from outside any task.
    await store.saveRun({ ...newRun(id, "done"), applications: { j1: "a1" } })
    const run = await runRow(id)
    assert.deepEqual(run.doc.applications, { j1: "a1" })
    assert.equal(run.task_id, taskId)
  }
)

test(
  "the legacy repair fails runs left running with no task, and only those",
  options,
  async () => {
    const legacy = "search-task-test-legacy"
    const tasked = "search-task-test-tasked"
    await store.saveRun(newRun(legacy))
    await store.saveRun(newRun(tasked))
    await query("update runs set task_id = 'some-task' where id = $1", [
      tasked,
    ])

    assert.ok((await repairLegacyRuns()) >= 1)
    const repaired = await runRow(legacy)
    assert.equal(repaired.status, "failed")
    assert.equal(repaired.doc.status, "failed")
    assert.equal(repaired.doc.error, RESTARTED)
    assert.equal((await runRow(tasked)).status, "running")
  }
)
