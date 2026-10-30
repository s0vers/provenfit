import assert from "node:assert/strict"
import { test } from "node:test"

import { formatElapsed, formatUsd } from "@/lib/format"
import { stagePlans, stripStages, taskHref } from "@/lib/task-view"

const stage = (name, status = "running") => ({
  stage: name,
  status,
  detail: "",
})
const statuses = (plan, task) => stripStages(plan, task).map((s) => s.status)

test("the strip marks stages behind the current one done, and an unreached one skipped", () => {
  // An upload marks only the step it starts, and a cached file never extracts.
  assert.deepEqual(
    statuses(stagePlans.resume, {
      status: "running",
      stages: [stage("read"), stage("facts")],
    }),
    ["done", "skipped", "running", "pending", "pending"]
  )
  assert.deepEqual(
    statuses(stagePlans.paste, {
      status: "done",
      stages: [stage("read"), stage("review"), stage("write")],
    }),
    ["done", "done", "done"]
  )
})

test("the strip keeps a stage's own status, ignores unplanned ones, and shows where a task stopped", () => {
  const stages = [
    stage("fetch", "done"),
    stage("embed", "done"),
    stage("rank", "done"),
    stage("rerank", "skipped"),
    stage("judge"),
    // The writer's stages show on the current line, not in the search's strip.
    stage("draft"),
  ]
  assert.deepEqual(statuses(stagePlans.search, { status: "running", stages }), [
    "done",
    "done",
    "done",
    "skipped",
    "running",
  ])
  assert.equal(
    statuses(stagePlans.search, { status: "failed", stages })[4],
    "failed"
  )
  assert.equal(
    statuses(stagePlans.search, { status: "cancelled", stages })[4],
    "skipped"
  )
})

test("each running task links back to its subject", () => {
  const link = (subject, runId = null, applicationId = null) =>
    taskHref({ subject, runId, applicationId })
  assert.equal(link("search", "r 1"), "/search?run=r%201")
  assert.equal(link("search"), "/search")
  assert.equal(link("application:a1"), "/applications/a1")
  assert.equal(link("posting:remoteok:42", "r1"), "/search?run=r1")
  assert.equal(link("posting:remoteok:42", "r1", "a9"), "/applications/a9")
  assert.equal(link("review:remoteok:42", "r1"), "/search?run=r1")
  assert.equal(link("knowledge"), "/profile")
  assert.equal(link("paste:0123abcd"), "/applications")
})

test("elapsed time and cost are compact numbers", () => {
  assert.equal(formatElapsed(0), "0:00")
  assert.equal(formatElapsed(42_900), "0:42")
  assert.equal(formatElapsed(725_000), "12:05")
  assert.equal(formatElapsed(3_725_000), "1:02:05")
  assert.equal(formatUsd(0.0042), "$0.0042")
  assert.equal(formatUsd(0.314), "$0.31")
})
