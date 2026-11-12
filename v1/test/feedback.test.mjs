import assert from "node:assert/strict"
import { test } from "node:test"

import { feedbackAdjust, rankJobs } from "@/lib/rag/retrieve"

test("marks on unrelated postings change nothing", () => {
  assert.equal(feedbackAdjust(0, 0), 0)
  assert.equal(feedbackAdjust(0.79, 0.79), 0)
})

test("a posting like one marked not a fit drops, more the closer it is", () => {
  const near = feedbackAdjust(0.9, 0)
  const nearer = feedbackAdjust(0.95, 0)
  assert.ok(near < 0 && nearer < near)
  assert.equal(feedbackAdjust(0.99, 0), nearer)
})

test("a posting like one applied to rises, and the two marks offset", () => {
  assert.ok(feedbackAdjust(0, 0.9) > 0)
  assert.equal(feedbackAdjust(0.9, 0.9), 0)
})

const unit = (...xs) => {
  const n = Math.hypot(...xs)
  return xs.map((x) => x / n)
}
const job = (id, company) => ({
  id,
  company,
  title: "Engineer",
  tags: [],
  description: "",
})
const kb = {
  chunks: [{ vector: unit(1, 0, 0) }],
  profile: { skills: [], experience: [], projects: [], headline: "" },
  preferences: { desiredRoles: [] },
}

test("a not-a-fit mark moves a similar posting below an unrelated one, but not at its own company", () => {
  const vectors = [unit(1, 0.3, 0), unit(1, 0, 0.6)]
  const jobs = [job("similar", "Acme"), job("other", "Globex")]
  const order = (feedback) =>
    rankJobs(kb, jobs, vectors, feedback).map((r) => r.jobId)
  assert.deepEqual(order([]), ["similar", "other"])
  const mark = (company) => [
    {
      verdict: "unfit",
      company,
      title: "",
      note: "",
      vector: unit(1, 0.32, 0),
    },
  ]
  assert.deepEqual(order(mark("Initech")), ["other", "similar"])
  assert.deepEqual(order(mark("ACME")), ["similar", "other"])
})
