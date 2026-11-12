import assert from "node:assert/strict"
import { test } from "node:test"

import { JobVerdictSchema, nextVerdict } from "@/lib/domain"

test("a verdict body accepts the three verdicts and null, and nothing else", () => {
  for (const verdict of ["applied", "ignored", "unfit", null])
    assert.equal(JobVerdictSchema.parse({ verdict }).verdict, verdict)
  assert.equal(JobVerdictSchema.safeParse({ verdict: "maybe" }).success, false)
  assert.equal(JobVerdictSchema.safeParse({}).success, false)
})

test("a note is trimmed, optional, and at most 200 characters", () => {
  assert.equal(JobVerdictSchema.parse({ verdict: "unfit" }).note, "")
  assert.equal(
    JobVerdictSchema.parse({ verdict: "unfit", note: "  too senior  " }).note,
    "too senior"
  )
  assert.equal(
    JobVerdictSchema.safeParse({ verdict: "unfit", note: "x".repeat(201) })
      .success,
    false
  )
})

test("choosing the verdict a posting already has clears it", () => {
  assert.equal(nextVerdict(undefined, "unfit"), "unfit")
  assert.equal(nextVerdict("unfit", "unfit"), null)
  assert.equal(nextVerdict("ignored", "applied"), "applied")
})
