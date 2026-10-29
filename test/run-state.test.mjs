import assert from "node:assert/strict"
import { test } from "node:test"

import {
  idleState,
  runFromTask,
  runReducer,
  searchReducer,
  stateFromRun,
  writtenSince,
} from "@/lib/run-state"
import { foldTask, initialTask } from "@/lib/task-state"

const run = (status) => ({
  id: "r1",
  status,
  criteria: { minScore: 7 },
  sources: [],
  jobs: [],
  ranked: [],
  judged: {},
  applications: {},
})

test("a stored run still marked running is shown as running", () => {
  assert.equal(stateFromRun(run("running")).status, "running")
  assert.equal(stateFromRun(run("done")).status, "done")
  assert.equal(stateFromRun(run("failed")).status, "error")
})

test("a write failure lands in failures", () => {
  const state = runReducer(idleState, {
    type: "write-failed",
    jobId: "j1",
    message: "Writing failed: boom",
  })
  assert.equal(state.failures.j1, "Writing failed: boom")
})

test("a verdict is set, replaced, and cleared per posting", () => {
  const unfit = { verdict: "unfit", note: "too senior" }
  let state = stateFromRun(run("done"), {
    j1: { verdict: "ignored", note: "" },
  })
  state = runReducer(state, { type: "verdict", jobId: "j2", mark: unfit })
  state = runReducer(state, { type: "verdict", jobId: "j1", mark: null })
  assert.deepEqual(state.verdicts, { j2: unfit })
})

test("a search's task events replay into the same view the live page had", () => {
  const criteria = { query: "designer", minScore: 70 }
  const job = { id: "j1", title: "Designer" }
  const events = [
    { seq: 1, type: "started" },
    { seq: 2, type: "run", runId: "r1", criteria },
    { seq: 3, type: "stage", stage: "fetch", status: "done", detail: "9" },
    { seq: 4, type: "ranked", jobs: [job], ranked: [{ jobId: "j1" }] },
    { seq: 5, type: "judging", jobId: "j1" },
    { seq: 6, type: "stage", stage: "judge", status: "running", detail: "1" },
  ]
  const fold = (all) =>
    all.reduce(
      (task, event) => foldTask(task, event, searchReducer),
      initialTask("t1", idleState)
    )

  const running = runFromTask(fold(events))
  assert.equal(running.status, "running")
  assert.equal(running.runId, "r1")
  assert.deepEqual(running.criteria, criteria)
  assert.deepEqual(running.jobs, [job])
  assert.deepEqual(running.judging, ["j1"])
  assert.equal(running.stages.fetch.status, "done")
  assert.equal(running.stages.judge.detail, "1")
  assert.equal(running.stages.embed.status, "pending")

  const failed = runFromTask(
    fold([...events, { seq: 7, type: "failed", message: "Boom", step: null }])
  )
  assert.equal(failed.status, "error")
  assert.equal(failed.error, "Boom")
  assert.equal(failed.stages.judge.status, "skipped")
  assert.deepEqual(failed.judging, [])
})

test("a cancelled run shows as stopped", () => {
  const state = stateFromRun(run("cancelled"))
  assert.equal(state.status, "error")
  assert.equal(state.error, "Cancelled.")
})

test("only applications stored after the page began following count as new", () => {
  const since = Date.parse("2026-10-30T10:00:00.000Z")
  const state = [
    {
      seq: 1,
      type: "application",
      jobId: "old",
      applicationId: "a1",
      at: "2026-10-30T09:59:00.000Z",
    },
    {
      seq: 2,
      type: "application",
      jobId: "new",
      applicationId: "a2",
      at: "2026-10-30T10:00:05.000Z",
    },
  ].reduce(searchReducer, idleState)
  assert.deepEqual(state.applications, { old: "a1", new: "a2" })
  assert.deepEqual(writtenSince(state, since), ["new"])
  assert.deepEqual(writtenSince(stateFromRun(run("done")), since), [])
})
