import assert from "node:assert/strict"
import { after, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

const unreachable = await testDatabase("provenfit_test_seen_memory")
const options = { skip: unreachable }

const { query } = await import("@/lib/db")
const { EMBEDDING_DIMENSIONS } = await import("@/lib/embedding-config")
const { seenJobs } = await import("@/lib/pipeline")
const { store } = await import("@/lib/store")

after(() => globalThis.provenfitPool?.end())

/** A unit vector along `axis`, leaning `lean` toward the next axis, so two of them can sit at any similarity. */
const vector = (axis, lean = 0) =>
  Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
    i === axis ? Math.sqrt(1 - lean * lean) : i === axis + 1 ? lean : 0
  )

const posting = (id, title, company) => ({
  id,
  source: "remotive",
  title,
  company,
  location: "Worldwide",
  remote: true,
  url: `https://example.com/jobs/${id}`,
  description: "Build the product with a small team. ".repeat(4),
  tags: [],
  salary: "",
  postedAt: "2026-10-20",
})

const run = (jobs, judged = [], applications = []) => ({
  id: `run-${jobs.length}-${judged.length}`,
  criteria: {},
  createdAt: "2026-10-30T00:00:00.000Z",
  status: "done",
  sources: [],
  jobs,
  ranked: [],
  judged: Object.fromEntries(judged.map((id) => [id, { score: 80 }])),
  applications: Object.fromEntries(applications.map((id) => [id, `app-${id}`])),
})

test("a run's seen postings are the ones it reviewed or wrote for, wherever they sit in the list", () => {
  const jobs = Array.from({ length: 30 }, (_, i) => posting(`j${i}`, `Engineer ${i}`, "Acme"))
  assert.deepEqual(
    seenJobs(run(jobs, ["j0", "j27"], ["j3"])).map((j) => j.id),
    ["j0", "j3", "j27"]
  )
  assert.deepEqual(seenJobs(run(jobs)), [])
})

test("only postings reviewed or opened are hidden from the next search", options, async () => {
  await query("delete from jobs")
  const listed = [
    posting("reviewed", "Frontend Engineer", "Acme"),
    posting("unread", "Data Engineer", "Acme"),
    posting("opened", "Platform Engineer", "Initech"),
  ]
  await store.savePostings(listed.map((job, i) => ({ job, hash: job.id, vector: vector(i * 4) })))
  await store.markShown(run(listed, ["reviewed"]), seenJobs(run(listed, ["reviewed"])))
  await store.markSeen("opened")
  const seen = await store.seenBefore(listed.map((job, i) => ({ job, vector: vector(i * 4) })))
  assert.deepEqual([...seen].sort(), [0, 2])
})

test("a repost is the same company and title, or a near-identical posting at another company", options, async () => {
  await query("delete from jobs")
  const reviewed = posting("seen", "Frontend Engineer", "Acme")
  await store.savePostings([{ job: reviewed, hash: "seen", vector: vector(0) }])
  await store.markShown(run([reviewed], ["seen"]), [reviewed])
  const candidates = [
    { job: posting("repost", "Frontend  Engineer!", "ACME"), vector: vector(40) },
    { job: posting("other-board", "Frontend Engineer (Remote)", "Acme Inc."), vector: vector(0, 0.2) },
    { job: posting("same-company", "Backend Engineer", "Acme"), vector: vector(0, 0.2) },
    { job: posting("unrelated", "Frontend Engineer", "Globex"), vector: vector(80) },
  ]
  assert.deepEqual([...(await store.seenBefore(candidates))].sort(), [0, 1])
})
