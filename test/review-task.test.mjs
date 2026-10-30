import assert from "node:assert/strict"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// A database of this file's own, since it writes a profile and the other files expect none.
const unreachable = await testDatabase("provenfit_test_review_task")
const options = { skip: unreachable }

// No model answers: a review served from the store must not need one.
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = "http://127.0.0.1:9/v1"
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { storeJudgement } = await import("@/lib/judgements")
const { currentKnowledgeBase } = await import("@/lib/knowledge")
const { startReview } = await import("@/lib/review")
const { store } = await import("@/lib/store")
const { untilSettled, readTask } = await import("@/lib/tasks")
const { POST } = await import("@/app/api/runs/[id]/review/route")

after(() => globalThis.provenfitPool?.end())

const job = {
  id: "review-task-1",
  source: "remotive",
  title: "Frontend Engineer",
  company: "Acme",
  location: "Worldwide",
  remote: true,
  url: "http://127.0.0.1:9/jobs/1",
  description: "Build the billing UI in React and TypeScript.",
  tags: [],
  salary: "",
  postedAt: "2026-10-20",
}
const judgement = {
  score: 88,
  verdict: "strong",
  summary: "Fits.",
  requirements: [],
  retrieved: [],
  model: "stub",
}
const run = (status) => ({
  id: `review-run-${status}`,
  createdAt: new Date().toISOString(),
  status,
  trigger: "scheduled",
  criteria: {
    query: "",
    location: "",
    remoteOnly: false,
    minScore: 70,
    sources: ["remotive"],
    includeSeen: false,
    onlyEligible: true,
  },
  sources: [],
  jobs: [job],
  ranked: [{ jobId: job.id, similarity: 0.5 }],
  judged: {},
  applications: {},
})
const post = (runId, body) =>
  POST(
    new Request("http://localhost/", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: runId }) }
  )

test(
  "a review of a listed posting lands in its run, from the store when it was reviewed before",
  options,
  async () => {
    for (const table of ["runs", "judgements", "chunks", "profile", "tasks"])
      await query(`delete from ${table}`)
    await store.saveProfile({
      profile: {
        name: "Jordan Rivera",
        headline: "Frontend engineer",
        email: "",
        phone: "",
        location: "",
        links: [],
        summary: "",
        experience: [],
        education: [],
        skills: [],
        projects: [],
        certifications: [],
      },
      preferences: {
        about: "",
        desiredRoles: [],
        locations: [],
        remoteOnly: false,
        seniority: "",
        workAuthorization: "",
        salaryNote: "",
      },
      resumeFileName: "cv.pdf",
    })
    await storeJudgement(await currentKnowledgeBase(), job, judgement)
    const done = run("done")
    await store.saveRun(done)

    const started = await startReview(done, job)
    await untilSettled(started.taskId)
    const task = await readTask(started.taskId)
    assert.equal(task.status, "done", task.error ?? "")
    assert.equal((await store.run(done.id)).judged[job.id].score, 88)
  }
)

test(
  "the route refuses a running search and a posting the run never listed",
  options,
  async () => {
    await store.saveRun(run("running"))
    assert.equal(
      (await post("review-run-running", { jobId: job.id })).status,
      409
    )
    assert.equal(
      (await post("review-run-done", { jobId: "other" })).status,
      404
    )
    assert.equal((await post("review-run-done", {})).status, 400)
  }
)
