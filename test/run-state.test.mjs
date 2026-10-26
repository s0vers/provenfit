import assert from "node:assert/strict"
import { test } from "node:test"

import { idleState, runReducer, stateFromRun } from "@/lib/run-state"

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
  let state = stateFromRun(run("done"), { j1: { verdict: "ignored", note: "" } })
  state = runReducer(state, { type: "verdict", jobId: "j2", mark: unfit })
  state = runReducer(state, { type: "verdict", jobId: "j1", mark: null })
  assert.deepEqual(state.verdicts, { j2: unfit })
})
