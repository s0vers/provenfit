// Cost and yield of the web-search job source. Runs the app's searchWebForJobs with fixed criteria and the
// candidate's home, prices its calls from llm_calls, and counts the grounded postings it returned.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-websearch.mjs <label>
import { appendFile, mkdir } from "node:fs/promises"

import { query } from "../lib/db.ts"
import { homeFrom } from "../lib/eligibility.ts"
import { searchWebForJobs } from "../lib/jobs/web-search.ts"
import { currentKnowledgeBase } from "../lib/knowledge.ts"
import { costUsd } from "../lib/pricing.ts"

const label = process.argv[2]
if (!label) throw new Error("Pass a label for this measurement")
const runId = `eval-web-${label}-${Date.now().toString(36)}`

const kb = await currentKnowledgeBase()
const criteria = {
  query: "Full-Stack Engineer",
  location: "",
  remoteOnly: false,
  onlyEligible: true,
  includeSeen: true,
  sources: ["web"],
  minScore: 70,
  maxJudged: 6,
  maxGenerated: 0,
}
const started = performance.now()
let postings = []
let error = null
try {
  postings = await searchWebForJobs({
    criteria,
    titles: [criteria.query],
    home: homeFrom(kb.profile, kb.preferences),
    runId,
  })
} catch (e) {
  error = e.message
}
const seconds = (performance.now() - started) / 1000
await new Promise((r) => setTimeout(r, 1500))
const calls = await query(
  "select model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, ok, error from llm_calls where run_id = $1",
  [runId]
)
const cost = calls.reduce(
  (s, c) =>
    s +
    costUsd(c.model, {
      inputTokens: c.input_tokens,
      outputTokens: c.output_tokens,
      cacheReadTokens: c.cache_read_tokens,
      cacheWriteTokens: c.cache_write_tokens,
      webSearches: c.web_searches,
    }),
  0
)
const summary = {
  label,
  at: new Date().toISOString(),
  postings: postings.length,
  companies: new Set(postings.map((p) => p.company.toLowerCase())).size,
  cost,
  perPosting: postings.length ? cost / postings.length : null,
  seconds,
  error,
  calls: calls.map((c) => ({
    model: c.model,
    in: c.input_tokens,
    cacheRead: c.cache_read_tokens,
    cacheWrite: c.cache_write_tokens,
    out: c.output_tokens,
    searches: c.web_searches, note: c.error })),
  titles: postings.map((p) => `${p.title} @ ${p.company} (${p.location})`),
}
await mkdir(".audit/hillclimb", { recursive: true })
await appendFile(".audit/hillclimb/websearch-eval.jsonl", `${JSON.stringify(summary)}\n`)
for (const t of summary.titles) console.log(`  ${t}`)
console.log(
  `${label}: ${summary.postings} postings from ${summary.companies} companies, $${cost.toFixed(4)}` +
    `${summary.perPosting ? ` ($${summary.perPosting.toFixed(4)} each)` : ""}, ${seconds.toFixed(0)}s, ` +
    `${calls.map((c) => `${c.model} in ${c.input_tokens} cache read ${c.cache_read_tokens} write ${c.cache_write_tokens} out ${c.output_tokens} searches ${c.web_searches}`).join("; ")}${error ? `, ERROR ${error}` : ""}`
)
process.exit(0)
