// Accuracy and cost of the knowledge-base conflict check on labeled cases, on the fictional fixture resume
// (Jordan Rivera). The fixture's reference profile is chunked as an upload would chunk it, and each case is a new
// fact against those chunks: some contradict one, some only add detail or repeat it. Each case gets its nearest
// fixture chunks as neighbors, as an import would, then the app's own findContradictions runs on all cases in one
// batch, as it does for one imported document. Nothing reads or writes the knowledge base; only llm_calls is used.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-conflicts.mjs <label> [repeats]
import { appendFile, mkdir, readFile } from "node:fs/promises"

import { query } from "../lib/db.ts"
import { embed } from "../lib/embeddings.ts"
import { findContradictions } from "../lib/knowledge.ts"
import { costUsd } from "../lib/pricing.ts"
import { embeddingText, profileChunks } from "../lib/rag/chunk.ts"

const label = process.argv[2]
const repeats = Number(process.argv[3] ?? 2)
if (!label) throw new Error("Pass a label for this measurement")

const cases = [
  { id: "t-start-date", contradicts: "exp-ledgerly-senior-frontend-engineer", text: "Senior Frontend Engineer at Ledgerly (Remote) from March 2021 to present, leading the billing dashboard's move to Next.js." },
  { id: "t-degree-years", contradicts: "education", text: "B.S. Computer Science, University of Texas at Austin, 2015 to 2019." },
  { id: "t-mentees", contradicts: "exp-ledgerly-senior-frontend-engineer", text: "At Ledgerly, mentored seven mid-level engineers and ran the frontend guild's monthly architecture review." },
  { id: "t-stars", contradicts: "project-tidepool", text: "Tidepool, the open-source offline-first forms library, had 450 GitHub stars as of 2026-10-21." },
  { id: "t-daily-users", contradicts: "exp-brightpath-analytics-frontend-engineer", text: "At Brightpath Analytics, built real-time analytics dashboards serving 900 daily users." },
  { id: "t-copperline-end", contradicts: "exp-copperline-studio-junior-web-developer", text: "Junior Web Developer at Copperline Studio in Austin from July 2018 to December 2019." },
  { id: "t-ledgerly-detail", contradicts: null, text: "At Ledgerly, added keyboard shortcuts across the billing dashboard and documented them in the design system." },
  { id: "t-skills-repeat", contradicts: null, text: "Testing tools: Playwright, Vitest, and Testing Library." },
  { id: "t-other-role", contradicts: null, text: "Freelance web developer for two Austin nonprofits in summer 2017, building WordPress sites." },
  { id: "t-tidepool-detail", contradicts: null, text: "Tidepool resolves conflicts when two offline edits sync to the same record." },
  { id: "t-degree-detail", contradicts: null, text: "Senior capstone at UT Austin: an accessible course-planning web app." },
  { id: "t-wcag-detail", contradicts: null, text: "Runs axe-core in CI to catch accessibility regressions before release." },
]

const profile = JSON.parse(await readFile(".audit/hillclimb/extract-profile-reference.json", "utf8").catch(() => { throw new Error("No reference profile yet. Run node scripts/eval-extract.mjs --save-reference first.") }))
const chunks = profileChunks(profile, "eval")
const chunkVectors = []
for (const c of chunks) chunkVectors.push((await embed([embeddingText(c)], "RETRIEVAL_DOCUMENT"))[0])
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)

const groups = []
for (const c of cases) {
  const [vector] = await embed([c.text], "RETRIEVAL_DOCUMENT")
  const neighbors = chunks
    .map((chunk, i) => ({ chunk, score: dot(vector, chunkVectors[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((n) => n.chunk)
  groups.push({
    fact: { id: c.id, kind: "note", title: c.id, header: "The candidate's background.", context: "", text: c.text, status: "confirmed", source: "eval", note: "", updatedAt: "" },
    neighbors,
  })
  if (c.contradicts && !neighbors.some((n) => n.id === c.contradicts)) console.log(`  note: ${c.id} target ${c.contradicts} is not among its neighbors`)
}

const markBefore = Number((await query("select coalesce(max(id), 0) as id from llm_calls"))[0].id)
const trials = []
for (let t = 0; t < repeats; t++) {
  const found = await findContradictions(groups)
  const flagged = new Set(found.map((f) => `${f.newId}>${f.existingId}`))
  const flaggedNew = new Set(found.map((f) => f.newId))
  const truePositives = cases.filter((c) => c.contradicts && flagged.has(`${c.id}>${c.contradicts}`)).length
  const falsePositives = cases.filter((c) => !c.contradicts && flaggedNew.has(c.id)).length
  trials.push({ truePositives, falsePositives, found: found.map((f) => `${f.newId}>${f.existingId}`) })
}
await new Promise((r) => setTimeout(r, 1500))
const calls = await query(
  "select model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches from llm_calls where id > $1 and purpose = 'find-conflicts'",
  [markBefore]
)
const cost =
  calls.reduce(
    (s, c) =>
      s +
      (costUsd(c.model, {
        inputTokens: c.input_tokens,
        outputTokens: c.output_tokens,
        cacheReadTokens: c.cache_read_tokens,
        cacheWriteTokens: c.cache_write_tokens,
        webSearches: c.web_searches,
      }) ?? NaN),
    0
  ) / Math.max(calls.length, 1)

const positives = cases.filter((c) => c.contradicts).length
const summary = { label, at: new Date().toISOString(), model: calls[0]?.model, perCall: cost, positives, negatives: cases.length - positives, trials }
await mkdir(".audit/hillclimb", { recursive: true })
await appendFile(".audit/hillclimb/conflicts-eval.jsonl", `${JSON.stringify(summary)}\n`)
for (const t of trials) console.log(`  caught ${t.truePositives}/${positives}, false alarms ${t.falsePositives}/${summary.negatives}`)
console.log(`${label}: ${summary.model}, $${cost.toFixed(4)} per call`)
process.exit(0)
