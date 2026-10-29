import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// A database of this file's own, since it writes a profile and the other files expect none.
const unreachable = await testDatabase("provenfit_test_search_writes")
const options = { skip: unreachable }

// A stub provider that gives every review a top score; anything else it is asked fails, which the search survives.
const strong = {
  score: 95,
  verdict: "strong",
  summary: "Fits every requirement.",
  requirements: [],
}
const asked = []
const server = createServer(async (request, response) => {
  let body = ""
  for await (const chunk of request) body += chunk
  const review = body.includes("You screen job postings")
  asked.push(review ? "judge" : "other")
  response.writeHead(review ? 200 : 500, { "content-type": "application/json" })
  response.end(
    JSON.stringify({
      id: "stub",
      object: "chat.completion",
      created: 0,
      model: "stub",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: JSON.stringify(review ? strong : {}),
          },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    })
  )
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { EMBEDDING_DIMENSIONS } = await import("@/lib/embedding-config")
const { jobSources } = await import("@/lib/jobs/sources")
const { runSearch } = await import("@/lib/pipeline")
const { jobText } = await import("@/lib/rag/retrieve")
const { store } = await import("@/lib/store")

after(() => {
  server.close()
  return globalThis.provenfitPool?.end()
})

const job = {
  id: "search-writes-1",
  source: "remotive",
  title: "Frontend Engineer",
  company: "Acme",
  location: "Worldwide",
  remote: true,
  url: "http://127.0.0.1:9/jobs/1",
  description:
    "Build the billing UI in React and TypeScript for a small product team. ".repeat(
      4
    ),
  tags: ["react"],
  salary: "",
  postedAt: "2026-10-20",
}

test(
  "a search reviews its matches and writes no application",
  options,
  async () => {
    for (const table of [
      "jobs",
      "runs",
      "applications",
      "judgements",
      "chunks",
      "profile",
    ])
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
        desiredRoles: ["Frontend Engineer"],
        locations: [],
        remoteOnly: false,
        seniority: "",
        workAuthorization: "",
        salaryNote: "",
      },
      resumeFileName: "cv.pdf",
    })
    // The posting's embedding and its requirement list are stored already, so the search needs no local model.
    const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
      i === 0 ? 1 : 0
    )
    const hash = createHash("sha256")
      .update(jobText(job))
      .digest("hex")
      .slice(0, 32)
    await store.savePostings([{ job, hash, vector }])
    await store.saveRequirements(job.id, {
      summary: "",
      seniority: "unclear",
      requirements: [],
    })
    jobSources.remotive.fetch = async () => [job]

    const events = []
    for await (const event of runSearch({
      query: "Frontend Engineer",
      location: "",
      remoteOnly: false,
      minScore: 70,
      sources: ["remotive"],
      includeSeen: true,
      onlyEligible: false,
    }))
      events.push(event)

    const done = events.find((e) => e.type === "done")
    assert.ok(done, JSON.stringify(events.find((e) => e.type === "error")))
    assert.equal(events.find((e) => e.type === "judged")?.judgement.score, 95)
    assert.ok(asked.includes("judge"))
    assert.equal(events.filter((e) => e.type === "application").length, 0)
    const run = await store.run(done.runId)
    assert.deepEqual(run.applications, {})
    assert.equal(
      (await query("select count(*)::int as n from applications"))[0].n,
      0
    )
  }
)
