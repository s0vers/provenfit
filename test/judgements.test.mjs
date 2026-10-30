import assert from "node:assert/strict"
import { after, beforeEach, test } from "node:test"

import { testDatabase } from "./test-db.mjs"

// Stored reviews go to a database of this file's own, so other test files cannot answer for these.
const unreachable = await testDatabase("provenfit_test_judgements")
const options = { skip: unreachable }

// The facts hash names the review's model, so a provider must be set up; nothing here calls it.
process.env.AI_PROVIDER = "openai-compatible"
process.env.AI_BASE_URL = "http://127.0.0.1:9/v1"
process.env.AI_MODEL_SMART = "stub"

const { query } = await import("@/lib/db")
const { reviewSlots } = await import("@/lib/funnel")
const { storeJudgement, storedJudgements } = await import("@/lib/judgements")

after(() => globalThis.provenfitPool?.end())
beforeEach(async () => {
  if (!unreachable) await query("delete from judgements")
})

const chunk = (id, kind, text) => ({
  id,
  kind,
  title: id,
  header: `Jordan Rivera > ${id}`,
  context: "",
  text,
  status: "confirmed",
  source: "resume:cv.pdf",
  note: "",
  updatedAt: "2026-10-01",
  vector: [],
})
const kb = {
  profile: { name: "Jordan Rivera", experience: [] },
  preferences: { locations: ["Lisbon"], remoteOnly: true, desiredRoles: ["Frontend Engineer"] },
  chunks: [
    chunk("exp-acme", "experience", "Built the billing queue in Go."),
    chunk("prefs", "preferences", "Wants remote work from Lisbon."),
  ],
  resumeFileName: "cv.pdf",
  builtAt: "2026-10-01T00:00:00.000Z",
}
const posting = (id, description = "Build the billing UI in React.") => ({
  id,
  source: "remotive",
  title: "Frontend Engineer",
  company: `Company ${id}`,
  location: "Worldwide",
  remote: true,
  url: `https://example.com/${id}`,
  description,
  tags: [],
  salary: "",
  postedAt: "2026-10-20",
})
const judgement = (score) => ({
  score,
  verdict: "good",
  summary: "Fits.",
  requirements: [],
  retrieved: [],
  model: "stub",
})

test("a posting reviewed against the same facts is served from the store", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  const stored = await storedJudgements(kb, [posting("a"), posting("b")])
  assert.deepEqual([...stored.keys()], ["a"])
  assert.equal(stored.get("a").score, 81)
})

test("a repost on another board, with the same text, is the same review", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  const repost = { ...posting("a2"), company: "Company a", source: "himalayas", url: "https://other.example/a" }
  assert.equal((await storedJudgements(kb, [repost])).get("a2")?.score, 81)
})

test("a posting whose text changed is reviewed again", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  const edited = posting("a", "Build the billing UI in React. Five years of Go required.")
  assert.equal((await storedJudgements(kb, [edited])).size, 0)
})

test("new or edited facts send every posting back for review, and drop the old reviews", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  const more = { ...kb, chunks: [...kb.chunks, chunk("exp-globex", "experience", "Led the React rewrite at Globex.")] }
  assert.equal((await storedJudgements(more, [posting("a")])).size, 0)
  await storeJudgement(more, posting("b"), judgement(70))
  assert.equal((await storedJudgements(kb, [posting("a")])).size, 0)
})

test("an application at one company sends back only that company's postings", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  await storeJudgement(kb, posting("b"), judgement(70))
  const applied = {
    ...kb,
    chunks: [
      ...kb.chunks,
      { ...chunk("history-company-a-frontend-engineer", "history", "Frontend Engineer at Company a. The candidate applied."), title: "Applied to Company a, Frontend Engineer" },
    ],
  }
  const stored = await storedJudgements(applied, [posting("a"), posting("b")])
  assert.deepEqual([...stored.keys()], ["b"])
  // A company whose name only starts the same way is a different company.
  const other = { ...posting("c"), company: "Company ab" }
  await storeJudgement(kb, other, judgement(65))
  assert.equal((await storedJudgements(applied, [other])).size, 1)
})

test("a change of location or remote in the preferences is a miss; the search's own criteria are not read", options, async () => {
  await storeJudgement(kb, posting("a"), judgement(81))
  const onsite = { ...kb, preferences: { ...kb.preferences, remoteOnly: false } }
  const elsewhere = { ...kb, preferences: { ...kb.preferences, locations: ["Berlin"] } }
  assert.equal((await storedJudgements(onsite, [posting("a")])).size, 0)
  assert.equal((await storedJudgements(elsewhere, [posting("a")])).size, 0)
  // A search typed for another city or remote only ranks and filters differently; the review reads none of it.
  assert.equal((await storedJudgements(kb, [posting("a")])).size, 1)
})

test("a review that ran without its requirement list is not kept", options, async () => {
  await storeJudgement(kb, posting("a"), { ...judgement(60), warnings: { "requirements-missing": "timed out" } })
  assert.equal((await storedJudgements(kb, [posting("a")])).size, 0)
})

test("served reviews free their slots for postings further down the list", options, async () => {
  const list = ["a", "b", "c", "d", "e"].map((id) => posting(id))
  await storeJudgement(kb, list[0], judgement(81))
  await storeJudgement(kb, list[2], judgement(77))
  const stored = await storedJudgements(kb, list)
  assert.deepEqual(reviewSlots(list.map((j) => j.id), new Set(stored.keys()), 2), ["b", "d"])
})
